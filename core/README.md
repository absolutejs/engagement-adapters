# @absolutejs/engagement

Provider-neutral contracts for sales enrichment and outreach activity in
AbsoluteJS. Applications depend on one `EngagementSource`; provider packages
such as `@absolutejs/engagement-apollo` implement that contract.

```ts
import type { EngagementSource } from "@absolutejs/engagement";

export const enrichLead = async (engagement: EngagementSource, email: string) =>
  engagement.enrichPerson?.({ email });
```

The package manifest exposes a required `engagement/source` slot. The hosted
AbsoluteJS.ai platform uses that slot to present compatible providers as
configuration choices while keeping credentials in the environment and provider
response shapes behind the shared contract.

## Providers

- [`@absolutejs/engagement-apollo`](https://www.npmjs.com/package/@absolutejs/engagement-apollo)
  — Apollo person and company enrichment, role-based people search, and
  outreach activity.

## License

Apache-2.0.

Company research includes bounded `searchCompanies`, typed provider intelligence,
and shared identity helpers. `companyIdentityMatch` permits whole-token brand
extensions only when the provider-returned domain matches exactly; it does not
accept a requested domain substituted for missing evidence. `selectCompanyIdentity`
rejects multiple distinct matching records. Optional intelligence fields allow
other providers to implement only their documented capabilities.

## Bounded people reveals

People searches can request `maxMatches: 1` to stop sequential reveals after one usable result. With `requireEmployerMatch: true`, a result counts only when it has a name, title, employer and the requested company domain. Rejected records remain in `people` for caller validation.

Results expose `revealsAttempted`, `revealsConfirmed` and per-ID `outcomes`. A later reveal failure throws `PersonSearchPartialError`; use `isPersonSearchPartialError` to recover successful results and accounting. Confirmed responses include explicit no-match responses. An unknown outcome must retain its reservation and must not be automatically retried. The error retains its original cause without copying provider response bodies into its message.

## Doctor

Run `absolute doctor --engagement` with Doctor 0.18 to review direct Apollo and Moltsets constructors. The check does not call enrichment services or spend provider credits. A constructor alone does not establish which provider the application selects.

## Health

`@absolutejs/engagement/health` gives `@absolutejs/health` one check,
`engagement_providers`, judged per provider method (`apollo:searchPeople`,
`moltsets:enrichPerson`).

```ts
import { createHealthChecker } from "@absolutejs/health";
import { createEngagementHealthChecks } from "@absolutejs/engagement/health";

const checker = createHealthChecker({ checks: createEngagementHealthChecks() });
```

`@absolutejs/engagement-apollo` and `-moltsets` record every call already. For
your own source, return `watchEngagementSource(source)`; other properties are
kept and wrapping twice records once.

A refused key (401), refused access (403) or exhausted credits (402, or
Apollo's `BILLING.LIMIT.CREDITS_EXHAUSTED`) fails at once. Rate limits
(`RateLimitError`), timeouts, unreachable or failing providers and unreadable
answers fail after repeated failures. A `PersonSearchPartialError` is judged by
the reveal failure that stopped it. A `RangeError` (the caller's own input) and
an abort of the caller's `signal` aren't recorded. The check keeps provider
and method names and outcome kinds only: never a person, company, email or
key.

`@absolutejs/health` 0.6 or 0.7 is an optional peer, used for types only.
