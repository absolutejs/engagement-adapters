// Static checks only. Never evaluate caller expressions or report option values.
const targets = [
  { name: "selectCompanyIdentity", from: "@absolutejs/engagement" },
  { name: "companyIdentityMatch", from: "@absolutejs/engagement" },
];
function inspectEngagement(review, { absent, unknown }) {
  const { call } = review;
  const nonblank = (v) => typeof v === "string" && !!v.trim();
  const arg = (i, key) =>
    call.argumentLiteral ? call.argumentLiteral(i, key) : unknown;
  function check(value, label, predicate) {
    if (value === unknown) review.pending.add(label);
    else if (!predicate(value)) review.errors.add("Supply " + label);
  }
  function engagement({ arg, check }) {
    check(arg(1), "a company name", nonblank);
    check(arg(2), "a company website", nonblank);
  }
  engagement({ ...review, arg, check });
}

export default {
  contract: 1,
  check(context) {
    if (!context.reviewSource)
      return [
        {
          id: "source",
          label: "engagement diagnostics",
          status: "skip",
          detail: "Use Doctor 0.147.0 or later for package source checks.",
        },
      ];
    return context.reviewSource(targets, inspectEngagement);
  },
};
