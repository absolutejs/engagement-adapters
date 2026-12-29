// Static checks only. Never evaluate caller expressions or report option values.
const targets = [
  {
    name: "apolloSource",
    methods: [
      "enrichCompany",
      "enrichPerson",
      "searchCompanies",
      "searchPeople",
      "listActivities",
    ],
    from: "@absolutejs/engagement-apollo",
    fields: { apiKey: "string", baseUrl: "string" },
  },
];
function inspectEngagementApollo(review, { absent, unknown }) {
  const { call, errors, pending } = review;
  const { get, warnings, optionalText, limit, range } = review;
  function selector(keys, message) {
    for (const key of keys) optionalText(key);
    if (keys.every((key) => get(key) === absent)) warnings.add(message);
  }
  if (call.method) {
    switch (call.method) {
      case "enrichCompany":
        selector(
          ["domain", "website", "linkedinUrl"],
          "Name alone returns no company. Provide domain, website or linkedinUrl",
        );
        optionalText("name");
        break;
      case "searchCompanies":
        selector(
          ["domain", "name"],
          "Provide name or domain to perform a company search",
        );
        if (
          typeof get("limit") === "number" &&
          (!Number.isInteger(get("limit")) ||
            get("limit") < 1 ||
            get("limit") > 100)
        )
          warnings.add(
            "Apollo rounds or clamps the company limit to 1 through 100",
          );
        else limit("limit");
        break;
      case "enrichPerson":
        selector(
          ["email", "linkedinUrl", "name"],
          "Identify the person before requesting a paid match",
        );
        optionalText("company");
        optionalText("domain");
        break;
      case "searchPeople": {
        optionalText("company");
        optionalText("domain");
        limit("limit");
        range("limit", 100);
        limit("maxMatches");
        range("maxMatches", 100);
        const cap = get("limit") === absent ? 6 : get("limit");
        if (
          typeof cap === "number" &&
          get("maxMatches") !== unknown &&
          typeof get("maxMatches") === "number" &&
          get("maxMatches") > cap
        )
          errors.add("Keep maxMatches within limit (default 6)");
        const match = get("requireEmployerMatch");
        if (match === unknown) pending.add("requireEmployerMatch");
        else if (match !== absent && typeof match !== "boolean")
          errors.add("Use a boolean for requireEmployerMatch");
        if (match === true) review.text("domain");
        const titles = call.members("titles", "list");
        if (titles) {
          for (const item of titles) {
            const value = item.literal("$self");
            if (value === unknown) pending.add("titles");
            else if (typeof value !== "string" || !value.trim())
              errors.add("Use nonblank role names in titles");
          }
        } else if (get("titles") !== absent) {
          if (get("titles") === unknown && !call.objectLiteral("titles"))
            pending.add("titles");
          else errors.add("Use an array for titles");
        }
        if (
          get("company") === absent &&
          get("domain") === absent &&
          (get("titles") === absent || titles?.length === 0)
        )
          warnings.add("Scope paid reveals by company, domain or titles");
        break;
      }
      case "listActivities":
        optionalText("contactEmail");
        optionalText("since");
        limit("limit", 0);
        if (
          typeof get("since") === "string" &&
          Number.isNaN(Date.parse(get("since")))
        )
          errors.add("Supply a valid timestamp for since");
        break;
    }
    return;
  }
  review.text("apiKey");
  if (review.prod && typeof get("apiKey") === "string")
    warnings.add("Load apiKey from a secret store in production");
  review.callback("fetchImpl", true);
  review.endpoint("baseUrl");
  if (typeof get("baseUrl") === "string" && /[?#]/u.test(get("baseUrl")))
    errors.add(
      "Remove query and fragment from baseUrl before appending API routes",
    );
  const target = targets.find(
    (entry) => entry.name === call.name && entry.from === call.from,
  );
  for (const [key, kind] of Object.entries(target.fields)) {
    const field = call.argumentField?.(0, key);
    if (!field || field.literal === absent) {
      continue;
    }
    const { literal: value, callback } = field;
    if (value === unknown && callback === unknown) {
      pending.add(key);
      continue;
    }
    const valid = Array.isArray(kind)
      ? kind.includes(value)
      : kind === "function"
        ? callback === true
        : typeof value === kind;
    if (!valid) {
      errors.add(
        "Set " +
          key +
          " to " +
          (Array.isArray(kind) ? "one of " + kind.join(", ") : "a " + kind),
      );
      continue;
    }
    if (["apiKey", "baseUrl"].includes(key) && !(value.trim().length > 0))
      errors.add("Use nonblank text for " + key);
  }
}
export default {
  contract: 1,
  check(context) {
    if (!context.reviewSource)
      return [
        {
          id: "source",
          label: "engagement-apollo diagnostics",
          status: "skip",
          detail: "Use Doctor 0.147.0 or later for package source checks.",
        },
      ];
    return context.reviewSource(targets, inspectEngagementApollo);
  },
};
