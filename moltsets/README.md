# @absolutejs/engagement-moltsets

Moltsets adapter for `@absolutejs/engagement`, with a small REST client for account monitoring. Prepared against the public API documentation on November 12, 2026. Live verification on November 12, 2026 (US Eastern) exercised the $27 account and search on 50 company domains, bounded recovery searches, and known-person lookups. This is a coverage pilot, not production acceptance or an accuracy guarantee.

```ts
import { moltsetsSource } from "@absolutejs/engagement-moltsets";

const source = moltsetsSource({
  apiKey: process.env.MOLTSETS_API_KEY!,
  onResponse(observation) {
    // Persist operation, outcome, quota metadata and retry timing.
    // Do not convert subscription records into Apollo reveal charges.
  },
});
const account = await source.client.getAccount();
const result = await source.searchPeople({
  domain: "example.com",
  titles: ["CEO", "Head of Partnerships"],
  limit: 2,
  requireEmployerMatch: true,
});
```

## Capabilities

- `searchPeople`: one bounded search, no hidden per-person reveals. Exact returned employer-domain filtering when a domain is supplied.
- `enrichPerson`: LinkedIn profile, email reverse lookup, or name plus company domain. Inputs lacking an adequate identifier return null. No automatic alternate-provider fallback.
- `searchCompanies`: company name/domain search; returned domain checked when specified.
- `enrichCompany`: one company search, accepting a unique domain/name identity. Returns available firmographics; missing ownership, funding, technologies and revenue amounts are not invented.
- `client.getAccount`, `getBilling`, `getUsage`: account reporting with original metadata.
- `client.businessEmail`: explicit work-email lookup by LinkedIn URL; never called automatically after a profile lookup.
- `client.reverseLinkedin`, `reverseEmail`, `profileByName`: original single-record envelopes.
- Raw `client.searchPeople`/`searchCompanies` accept documented Moltsets filters and return the envelope without normalization.

No activity-sync capability is advertised. No mobile phone tokens, purchases, personal-email lookups, implicit pagination, or automatic retries occur. Custom fetch injection supports fixtures. The production origin is fixed and redirects are refused to avoid forwarding credentials.

## Accounting and retries

A people-search result reports `searchRequests: 1`, `revealsAttempted: 0`, `recordsReturned` before local filtering, and original `metadata`. Moltsets can return full contacts in the search response itself. **Do not use Apollo's per-reveal charging logic or the legacy assumption that people.length <= revealsAttempted.** Application admission must count search records/requests independently of enrichment records, subscription costs, and phone-token balances.

Normal misses return `not_found`; HTTP 404 is an endpoint error. Provider errors carry safe codes, never response messages or credentials. `MoltsetsRateLimitError` extends the shared `RateLimitError` and retains retry timing. Account-wide concurrency and durable quota scheduling belong in the host application; separate adapter instances do not coordinate limits. Quota metadata must be persisted even when all records are filtered out. A timeout has an unknown provider outcome and is not automatically retried.

Search pages are limited to 25; free accounts allow at most 10. The default is 8 for people and 5 for companies. Limits are not adjusted by silently purchasing or upgrading plans.

## Data semantics

`businessEmailRisk` preserves A/B/C/D/F or null. These grades measure deliverability, **not identity or employment confidence**. D addresses are omitted from normalized emails; C/F/missing-grade addresses remain explicitly graded for caller policy. Business emails only populate `emails`; personal addresses are never silently treated as work addresses. Validation dates are retained separately. Raw provider data can include personal information: callers must scope storage and apply their retention policy.

Revenue ranges remain display text with a null numeric amount; currency stays null unless supported by a future verified contract. Company search does not replace all Apollo intelligence fields. Domain/title checks do not independently prove current employment.

## Integration requirements

Use customer-scoped credentials and caches. Review the provider's customer-product/export and agency restrictions against the host application's actual use. Sharing this SDK does not share the client's subscription or data.

Before replacing an existing adapter: verify target-market contact coverage, provenance through save/export, missing-data behavior, account quota UI, payer attribution, and error/retry behavior. Preserve historical Apollo records and keep activity sync separate if still needed.

## Sources

- [API index](https://developer.moltsets.com/llms.txt)
- [People search](https://developer.moltsets.com/api-reference/search/search-for-people)
- [Company search](https://developer.moltsets.com/api-reference/search/search-for-companies)
- [Email risk grades](https://developer.moltsets.com/moltsets-data/email-risk-scores)
- [Rate limits](https://developer.moltsets.com/getting-started/rate-limits)
- [Terms](https://moltsets.com/terms-of-service/)

## Live account telemetry caveat

Documentation calls account endpoints free, but the tested account's billing response listed token costs of 1 for account/billing/usage, and its usage history counted the two preceding account reads as two tokens. Its unlimited balance remained -1 and its search/enrichment fair-use windows remained untouched by those initial reads. Preserve both the vendor counters and subscription status; do not interpret the token counter as an additional dollar charge or claim that it never increments.

## Expanded evaluation findings

A 50-company first pass returned work emails at 35 companies. Additional title searches raised raw availability to 42, but one recovery was a false employer match: Calendly customers with booking-page websites were returned under calendly.com. A domain match is a provider assertion, not verified employment. Callers must reconcile employer labels, official evidence and role relevance; the adapter does not perform independent verification. First-page title matches can include junior roles, assistants and unrelated executives. Distinct profile URLs with matching names must not be merged on name alone.

Live name-plus-company lookups incremented the account search quota, while the enrichment counter remained unchanged. Use returned account counters and operation-specific telemetry instead of inferring a quota bucket from the SDK method name. Operational fixtures cover provider errors, cancellation, timeouts, rate limits, rejected-row accounting and ambiguous company records. They do not establish application save/export or production acceptance.

## Doctor

Run `absolute doctor --engagement` or `absolute doctor --engagement-moltsets` with Doctor 0.18. Doctor checks the API key argument and injected fetch callback without contacting the provider. Runtime credentials and account permissions remain unverified.

## Health

Nothing to wire: every call is recorded for the `engagement_providers` check
in `@absolutejs/engagement/health` (0.0.15+), keyed by method. See that
package's README for what fails the check.
