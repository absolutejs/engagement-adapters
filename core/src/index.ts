// @absolutejs/engagement — the contract every sales-engagement adapter implements.
//
// A provider (Apollo, Outreach, Salesloft, …) is normalized to ONE shape with two jobs:
//   1. enrichment — resolve a person/company from sparse input.
//   2. activity   — the outreach that has actually happened, on a unified timeline.
//
// Every field that a provider might not return is `| null` rather than optional, so a
// consumer never has to guess whether "missing" means "absent" or "not asked for". The
// untyped provider payload is preserved on `raw` for callers that need a field we have
// not normalized yet.

/** Provider failure metadata safe to expose without response bodies or credentials. */
export class EngagementProviderError extends Error {
  constructor(
    public readonly provider: string,
    public readonly status: number,
    public readonly operation: string,
  ) {
    super(`${provider}: ${operation} failed (HTTP ${status})`);
    this.name = "EngagementProviderError";
  }
}

/**
 * Thrown by an adapter when the provider reports a rate limit (e.g. HTTP 429), so
 * a consumer can DEFER (retry when the window resets) instead of mistaking it for
 * "no results found". Other provider failures throw EngagementProviderError (or an
 * adapter subclass); null/[] means the provider genuinely found nothing.
 */
export class RateLimitError extends Error {
  constructor(public readonly provider: string) {
    super(`${provider}: rate limited`);
    this.name = "RateLimitError";
  }
}

export type NormalizedPerson = {
  /** Every known address (work + personal), best-first and de-duplicated. The
   *  primary is `emails[0]`; empty when the provider returned none. One list, so
   *  there's a single source of truth (no separate "primary" field to drift). */
  emails: string[];
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  title: string | null;
  company: string | null;
  companyDomain: string | null;
  // Public profile URLs the provider knows for this person — each a real way to
  // reach them (connect/DM). Null when the provider has no handle for that
  // network. `linkedinUrl` is the most common; the rest are populated when known.
  linkedinUrl: string | null;
  twitterUrl: string | null;
  facebookUrl: string | null;
  githubUrl: string | null;
  photoUrl: string | null;
  location: string | null;
  raw?: unknown;
};

/** Provider-supplied company financial data, not an audited filing. */
export type CompanyRevenue = {
  amount: number | null;
  display: string | null;
  currency: string | null;
  basis: "provider_estimate";
  provider: string;
  observedAt: string;
};

export type CompanyReference = {
  providerId: string | null;
  name: string | null;
  domain: string | null;
  country: string | null;
  employeeCount: number | null;
  industries: string[];
};

/** Provider observations, never inferred customer counts or subscription pricing. */
export type CompanyIntelligence = {
  provider: string;
  observedAt: string;
  sourceUrl: string | null;
  websiteUrl: string | null;
  location: string | null;
  industries: string[];
  keywords: string[];
  technologies: string[];
  retailLocationCount: number | null;
  activeRetailLocationCount: number | null;
  parent: CompanyReference | null;
  ultimateParent: CompanyReference | null;
  parentIds: string[];
  subsidiaries: CompanyReference[];
  subsidiaryCount: number | null;
  totalFunding: number | null;
  latestFundingStage: string | null;
  latestFundingDate: string | null;
};

export type NormalizedCompany = {
  intelligence?: CompanyIntelligence | null;
  providerId?: string | null;
  annualRevenue?: CompanyRevenue | null;
  name: string | null;
  domain: string | null;
  industry: string | null;
  employeeCount: number | null;
  foundedYear: number | null;
  linkedinUrl: string | null;
  description: string | null;
  raw?: unknown;
};

export type EngagementChannel =
  | "call"
  | "email"
  | "linkedin"
  | "meeting"
  | "other";

export type EngagementDirection = "inbound" | "outbound";

/**
 * One outreach touchpoint, normalized. `kind` is the provider's own event name (e.g.
 * "email_sent", "email_opened", "email_replied", "linkedin_message") kept verbatim so no
 * fidelity is lost; `channel` + `direction` are the normalized axes a consumer can rely on.
 */
export type EngagementActivity = {
  id: string;
  channel: EngagementChannel;
  direction: EngagementDirection;
  kind: string;
  occurredAt: string;
  subject: string | null;
  preview: string | null;
  contactEmail: string | null;
  contactName: string | null;
  raw?: unknown;
};

export type EnrichPersonQuery = {
  email?: string;
  name?: string;
  company?: string;
  domain?: string;
  linkedinUrl?: string;
};

export type EnrichCompanyQuery = {
  domain?: string;
  name?: string;
  website?: string;
  linkedinUrl?: string;
  signal?: AbortSignal;
};

/** One bounded page; no implicit enrichment or paid pagination. */
export type CompanySearchQuery = {
  domain?: string;
  name?: string;
  limit?: number;
  signal?: AbortSignal;
};
export type CompanySearchResult = {
  companies: NormalizedCompany[];
  searchRequests: number;
};

/**
 * Find the people at a company who match a set of role/title hints — "who are the
 * partnerships leads at X". A provider resolves this from its own DB (reliable +
 * instant, vs scraping the web). `titles` are matched loosely against each
 * person's title; `limit` caps how many people to return.
 */
export type PersonSearchQuery = {
  /** Stop sequential reveals once this many acceptable people are found. */
  maxMatches?: number;
  /** Require name, title, employer and exact requested domain before counting a match. */
  requireEmployerMatch?: boolean;
  company?: string;
  domain?: string;
  titles?: string[];
  limit?: number;
};

export type ActivityQuery = {
  contactEmail?: string;
  /** ISO-8601 lower bound — only activities at or after this instant. */
  since?: string;
  limit?: number;
};

/**
 * The result of a people search, carrying the resolved people PLUS the paid-call
 * counts the search actually incurred — so a metered caller bills the work that
 * happened, not just the rows that survived. `revealsAttempted` is every per-person
 * reveal fired (a provider charges per reveal even when one resolves to nothing);
 * `searchRequests` is the underlying search call(s). `people` is the non-null
 * resolved subset — always `<= revealsAttempted`.
 */
export type PersonSearchResult = {
  people: NormalizedPerson[];
  revealsAttempted: number;
  /** Successfully returned reveal responses, including explicit no-match results. */
  revealsConfirmed?: number;
  outcomes?: Array<{
    id: string;
    status: "fulfilled" | "rejected" | "unknown";
  }>;
  searchRequests: number;
};

/** Successful paid responses survive a later reveal failure; unknown attempts must not be replayed automatically. */
export class PersonSearchPartialError extends EngagementProviderError {
  readonly code = "ENGAGEMENT_PERSON_SEARCH_PARTIAL";
  constructor(
    public readonly result: PersonSearchResult,
    cause: unknown,
  ) {
    super(
      "engagement",
      cause instanceof EngagementProviderError ? cause.status : 0,
      "people reveal",
    );
    this.cause = cause;
    this.message =
      "People search stopped after a reveal failure; inspect partial accounting";
    this.name = "PersonSearchPartialError";
  }
}
export const isPersonSearchPartialError = (
  error: unknown,
): error is PersonSearchPartialError => {
  if (
    !error ||
    typeof error !== "object" ||
    Reflect.get(error, "code") !== "ENGAGEMENT_PERSON_SEARCH_PARTIAL"
  )
    return false;
  const result = Reflect.get(error, "result");
  return (
    !!result &&
    typeof result === "object" &&
    Array.isArray(result.people) &&
    Number.isSafeInteger(result.revealsAttempted) &&
    Number.isSafeInteger(result.revealsConfirmed) &&
    result.revealsConfirmed >= 0 &&
    result.revealsAttempted > result.revealsConfirmed &&
    Number.isSafeInteger(result.searchRequests)
  );
};

/**
 * A sales-engagement provider. Every capability is optional so an adapter can implement
 * only what its provider (and the caller's plan) supports — a consumer checks for the
 * method before calling it.
 */
export type EngagementSource = {
  /** Stable provider id, e.g. "apollo". */
  readonly id: string;
  enrichPerson?: (query: EnrichPersonQuery) => Promise<NormalizedPerson | null>;
  enrichCompany?: (
    query: EnrichCompanyQuery,
  ) => Promise<NormalizedCompany | null>;
  /** Find the decision-makers at a company by role — returns fully-resolved
   *  people (name, LinkedIn, email when the plan allows) plus the paid-call counts
   *  the search incurred, so a metered caller bills the work accurately. */
  searchCompanies?: (query: CompanySearchQuery) => Promise<CompanySearchResult>;
  searchPeople?: (query: PersonSearchQuery) => Promise<PersonSearchResult>;
  listActivities?: (query: ActivityQuery) => Promise<EngagementActivity[]>;
};

export {
  companyWebsiteDomain,
  companyIdentityMatch,
  selectCompanyIdentity,
} from "./companyIdentity";

export { watchEngagementSource } from "./healthLog";
