// Review syntax only. Never invoke a transport or repeat caller values.
const from = "@absolutejs/engagement-moltsets";
const targets = [
  {
    from,
    name: "moltsetsSource",
    methods: [
      "searchPeople",
      "searchCompanies",
      "enrichCompany",
      "enrichPerson",
    ],
  },
  {
    from,
    name: "createMoltsetsClient",
    methods: [
      "searchPeople",
      "searchCompanies",
      "reverseLinkedin",
      "reverseEmail",
      "profileByName",
      "businessEmail",
      "getAccount",
      "getBilling",
      "getUsage",
    ],
  },
];
function inspectEngagementMoltsets(review, { absent, unknown }) {
  const { call, get, errors, warnings, pending, optionalText, limit, range } =
    review;
  const method = call.method;
  if (!method) {
    review.text("apiKey");
    const key = get("apiKey");
    if (typeof key === "string") {
      if (/\s/u.test(key)) errors.add("Remove whitespace from apiKey");
      if (review.prod)
        warnings.add("Supply apiKey from a secret store in production");
    }
    optionalText("userAgent");
    const ua = get("userAgent");
    if (typeof ua === "string" && /[\r\n]/u.test(ua))
      errors.add("Remove newlines from userAgent");
    limit("timeoutMs");
    review.callback("fetch", true);
    review.callback("onResponse", true);
    return;
  }
  const raw = call.name === "createMoltsetsClient";
  function address(value) {
    if (
      typeof value === "string" &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value.trim())
    )
      warnings.add("Check the email address before sending a lookup");
  }
  function domain(value) {
    if (typeof value !== "string") return;
    try {
      const u = new URL(value.includes("://") ? value : "https://" + value);
      if (
        !["https:", "http:"].includes(u.protocol) ||
        u.username ||
        u.password ||
        !u.hostname
      )
        throw Error();
    } catch {
      errors.add("Supply a valid credential-free domain or website");
    }
  }
  function arg(index, label) {
    const value = call.argumentLiteral(index);
    if (value === unknown) pending.add(label);
    else if (typeof value !== "string" || !value.trim())
      errors.add("Supply nonblank " + label);
    return value;
  }
  if (method === "searchPeople" || method === "searchCompanies") {
    limit("limit");
    range("limit", 25);
    const cap = get("limit");
    if (typeof cap === "number" && cap > 10)
      warnings.add("Confirm plan access above the free limit of 10");
    if (raw) {
      if (call.argumentLiteral(0) !== unknown || call.isArray?.("$self"))
        errors.add("Provide a search filter object");
      return;
    }
  }
  if (raw) {
    switch (method) {
      case "getUsage": {
        const period = call.argumentLiteral(0);
        if (period === unknown) pending.add("period");
        else if (
          period !== absent &&
          !["today", "week", "month", "billing_cycle"].includes(period)
        )
          errors.add("Use today, week, month or billing_cycle for period");
        break;
      }
      case "getAccount":
      case "getBilling": {
        const signal = call.argumentLiteral(0);
        if (signal !== absent && signal !== unknown)
          errors.add("Supply an AbortSignal or omit it");
        else if (signal === unknown) pending.add("signal");
        break;
      }
      case "profileByName":
        arg(0, "name");
        domain(arg(1, "companyDomain"));
        break;
      case "reverseEmail":
        address(arg(0, "email"));
        break;
      case "reverseLinkedin":
      case "businessEmail":
        domain(arg(0, "linkedinUrl"));
        break;
    }
    return;
  }
  optionalText("domain");
  domain(get("domain"));
  optionalText("name");
  switch (method) {
    case "searchPeople": {
      optionalText("company");
      if (get("company") === absent && get("domain") === absent)
        errors.add("Supply company or domain");
      limit("offset", 0);
      limit("maxMatches");
      range("maxMatches", 25);
      const cap = get("limit") === absent ? 8 : get("limit");
      if (
        typeof cap === "number" &&
        typeof get("maxMatches") === "number" &&
        get("maxMatches") > cap
      )
        errors.add("Keep maxMatches within limit (default 8)");
      const match = get("requireEmployerMatch");
      if (match === unknown) pending.add("requireEmployerMatch");
      else if (match !== absent && typeof match !== "boolean")
        errors.add("Use a boolean for requireEmployerMatch");
      if (match === true) review.text("domain");
      const titles = call.members("titles", "list");
      if (titles) {
        for (const item of titles) {
          const v = item.literal("$self");
          if (v === unknown) pending.add("titles");
          else if (typeof v !== "string" || !v.trim())
            errors.add("Use nonblank titles");
        }
      } else if (get("titles") !== absent) {
        if (get("titles") === unknown && !call.objectLiteral("titles"))
          pending.add("titles");
        else errors.add("Use an array of titles");
      }
      break;
    }
    case "searchCompanies":
      if (get("name") === absent && get("domain") === absent)
        errors.add("Supply name or domain");
      break;
    case "enrichCompany":
      optionalText("website");
      if (get("domain") === absent) domain(get("website"));
      if (get("domain") === absent && get("website") === absent)
        warnings.add("Provide domain or website to avoid a null result");
      break;
    case "enrichPerson":
      optionalText("linkedinUrl");
      optionalText("email");
      address(get("email"));
      if (
        get("linkedinUrl") === absent &&
        get("email") === absent &&
        (get("name") === absent || get("domain") === absent)
      )
        warnings.add("Supply linkedinUrl, email or a name and employer domain");
      break;
  }
}
export default {
  contract: 1,
  check(context) {
    if (!context.reviewSource)
      return [
        {
          id: "source",
          label: "engagement-moltsets diagnostics",
          status: "skip",
          detail: "Use Doctor 0.147.0 or later for package source checks.",
        },
      ];
    return context.reviewSource(targets, inspectEngagementMoltsets);
  },
};
