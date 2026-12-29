import {
  selectCompanyIdentity,
  RateLimitError,
  watchEngagementSource,
  type EngagementSource,
  type NormalizedPerson,
  type NormalizedCompany,
  type PersonSearchQuery,
  type PersonSearchResult,
} from "@absolutejs/engagement";

export type JsonRecord = Record<string, unknown>;
export type MoltsetsEnvelope = {
  status: "ok" | "not_found";
  results: JsonRecord | null;
  metadata: JsonRecord;
};
export type MoltsetsOperation =
  | "search_people"
  | "search_companies"
  | "linkedin_to_business_email"
  | "reverse_linkedin_lookup"
  | "reverse_email_lookup"
  | "search_business_profile_by_name"
  | "get_account"
  | "get_billing"
  | "get_usage";
export type MoltsetsObservation = {
  operation: MoltsetsOperation;
  status: "ok" | "not_found";
  metadata: JsonRecord;
  retryAfterSeconds: number | null;
};
export type MoltsetsOptions = {
  apiKey: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  userAgent?: string;
  /** Called once for each completed response, including a normal miss. No contact data or key. */
  onResponse?: (observation: MoltsetsObservation) => void;
};
export class MoltsetsError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly operation: MoltsetsOperation,
    options?: ErrorOptions,
  ) {
    super(`moltsets: ${operation} failed (${status}, ${code})`, options);
    this.name = "MoltsetsError";
  }
}
export class MoltsetsRateLimitError extends RateLimitError {
  constructor(
    public readonly code: string,
    public readonly retryAfterSeconds: number | null,
    public readonly operation: MoltsetsOperation,
  ) {
    super("moltsets");
  }
}
const record = (v: unknown): v is JsonRecord =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim() : null;
const count = (v: unknown) => {
  if (
    (typeof v !== "number" && typeof v !== "string") ||
    (typeof v === "string" && !v.trim())
  )
    return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const url = (v: unknown) => {
  const s = str(v);
  if (!s) return null;
  try {
    const u = new URL(s.includes("://") ? s : `https://${s}`);
    return ["http:", "https:"].includes(u.protocol) &&
      !u.username &&
      !u.password
      ? u.href
      : null;
  } catch {
    return null;
  }
};
const domain = (v: unknown) => {
  const u = url(v);
  return u ? new URL(u).hostname.toLowerCase().replace(/^www\./u, "") : null;
};
const email = (v: unknown) => {
  const s = str(v);
  return s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(s) ? s : null;
};
const allowedCodes = new Set([
  "invalid_input",
  "unauthorized",
  "account_inactive",
  "insufficient_tokens",
  "insufficient_phone_tokens",
  "plan_restricted",
  "fair_use_limit_exceeded",
  "fair_use_requests_exceeded",
  "rate_limited",
  "search_concurrency_exceeded",
  "tool_not_found",
  "internal_error",
  "forbidden",
]);
const boundedLimit = (value = 8) => {
  if (!Number.isSafeInteger(value) || value < 1 || value > 25)
    throw new RangeError(
      "Moltsets search limit must be 1–25 (free plan: at most 10)",
    );
  return value;
};

/** Single-record REST client. No implicit pagination, enrichment, phone lookup, or retry. */
export const createMoltsetsClient = (options: MoltsetsOptions) => {
  if (!options.apiKey.trim() || /\s/u.test(options.apiKey))
    throw new TypeError("A non-empty Moltsets API key is required");
  const timeoutMs = options.timeoutMs ?? 30_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0)
    throw new RangeError("timeoutMs must be positive");
  const userAgent =
    options.userAgent ?? "@absolutejs/engagement-moltsets/0.0.1";
  if (!userAgent.trim() || /[\r\n]/u.test(userAgent))
    throw new TypeError("A valid User-Agent is required");
  const transport = options.fetch ?? globalThis.fetch;
  const call = async (
    operation: MoltsetsOperation,
    body: JsonRecord,
    signal?: AbortSignal,
  ): Promise<MoltsetsEnvelope> => {
    signal?.throwIfAborted();
    let response: Response;
    try {
      response = await transport(
        `https://api.moltsets.com/api/v1/tools/${operation}`,
        {
          method: "POST",
          redirect: "error",
          headers: {
            Authorization: `Bearer ${options.apiKey}`,
            "Content-Type": "application/json",
            "User-Agent": userAgent,
          },
          body: JSON.stringify(body),
          signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
            : AbortSignal.timeout(timeoutMs),
        },
      );
    } catch (error) {
      if (signal?.aborted) signal.throwIfAborted();
      throw new MoltsetsError(0, "transport_outcome_unknown", operation, {
        cause: error,
      });
    }
    signal?.throwIfAborted();
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      signal?.throwIfAborted();
      if (response.status === 429)
        throw new MoltsetsRateLimitError(
          "rate_limited",
          count(response.headers.get("Retry-After")),
          operation,
        );
      throw new MoltsetsError(response.status, "invalid_response", operation);
    }
    signal?.throwIfAborted();
    const metadata =
      record(payload) && record(payload.metadata) ? payload.metadata : {};
    const retryAfterSeconds =
      count(response.headers.get("Retry-After")) ?? count(metadata.retry_after);
    if (!response.ok) {
      const rawCode =
        record(payload) && record(payload.error)
          ? str(payload.error.code)
          : null;
      const code =
        rawCode && allowedCodes.has(rawCode) ? rawCode : "provider_error";
      if (response.status === 429)
        throw new MoltsetsRateLimitError(code, retryAfterSeconds, operation);
      throw new MoltsetsError(response.status, code, operation);
    }
    if (
      !record(payload) ||
      (payload.status !== "ok" && payload.status !== "not_found") ||
      !(payload.results === null || record(payload.results))
    )
      throw new MoltsetsError(502, "invalid_response", operation);
    const result: MoltsetsEnvelope = {
      status: payload.status as MoltsetsEnvelope["status"],
      results: payload.results as JsonRecord | null,
      metadata,
    };
    options.onResponse?.({
      operation,
      status: result.status,
      metadata,
      retryAfterSeconds,
    });
    return result;
  };
  return {
    searchPeople: (
      query: JsonRecord & { limit?: number },
      signal?: AbortSignal,
    ) =>
      call(
        "search_people",
        { ...query, limit: boundedLimit(query.limit) },
        signal,
      ),
    searchCompanies: (
      query: JsonRecord & { limit?: number },
      signal?: AbortSignal,
    ) =>
      call(
        "search_companies",
        { ...query, limit: boundedLimit(query.limit) },
        signal,
      ),
    businessEmail: (linkedinUrl: string, signal?: AbortSignal) =>
      call("linkedin_to_business_email", { linkedin_url: linkedinUrl }, signal),
    reverseLinkedin: (linkedinUrl: string, signal?: AbortSignal) =>
      call("reverse_linkedin_lookup", { linkedin_url: linkedinUrl }, signal),
    reverseEmail: (address: string, signal?: AbortSignal) =>
      call("reverse_email_lookup", { email: address }, signal),
    profileByName: (
      name: string,
      companyDomain: string,
      signal?: AbortSignal,
    ) =>
      call(
        "search_business_profile_by_name",
        { name, company: companyDomain },
        signal,
      ),
    getAccount: (signal?: AbortSignal) => call("get_account", {}, signal),
    getBilling: (signal?: AbortSignal) => call("get_billing", {}, signal),
    getUsage: (
      period: "today" | "week" | "month" | "billing_cycle" = "billing_cycle",
      signal?: AbortSignal,
    ) => call("get_usage", { period }, signal),
  };
};
export type EmailRisk = "A" | "B" | "C" | "D" | "F";
export type MoltsetsPerson = NormalizedPerson & {
  businessEmailRisk: EmailRisk | null;
  businessEmailValidatedAt: string | null;
};
const normalizePerson = (p: JsonRecord): MoltsetsPerson => {
  const company = record(p.company) ? p.company : {};
  const grade = str(
    p.business_email_risk_score ?? p.work_email_confirmed_risk_score,
  );
  const businessEmailRisk =
    grade && ["A", "B", "C", "D", "F"].includes(grade)
      ? (grade as EmailRisk)
      : null;
  const workEmail = email(p.business_email ?? p.work_email_confirmed);
  const firstName = str(p.first_name),
    lastName = str(p.last_name);
  return {
    name:
      str(p.full_name) ??
      ([firstName, lastName].filter(Boolean).join(" ") || null),
    firstName,
    lastName,
    title: str(p.title),
    company: str(company.name ?? p.current_company),
    companyDomain: domain(
      company.domain ?? company.website_url ?? p.current_company_url,
    ),
    linkedinUrl: url(p.linkedin_url ?? p.linkedinurl),
    location:
      [p.city, p.state, p.country].map(str).filter(Boolean).join(", ") || null,
    // Business emails only: personal addresses are never silently promoted to work emails.
    emails: workEmail && businessEmailRisk !== "D" ? [workEmail] : [],
    businessEmailRisk,
    businessEmailValidatedAt: str(
      p.business_email_validated_at ?? p.work_email_confirmed_status,
    ),
    twitterUrl: null,
    facebookUrl: null,
    githubUrl: null,
    photoUrl: null,
    raw: p,
  };
};
const normalizeCompany = (p: JsonRecord): NormalizedCompany => ({
  intelligence: {
    provider: "moltsets",
    observedAt: new Date().toISOString(),
    sourceUrl: url(p.linkedin_url),
    websiteUrl: url(p.website_url ?? p.domain),
    location:
      [p.city, p.state, p.country].map(str).filter(Boolean).join(", ") || null,
    industries: str(p.industry) ? [str(p.industry)!] : [],
    keywords: [],
    technologies: [],
    retailLocationCount: null,
    activeRetailLocationCount: null,
    parent: null,
    ultimateParent: null,
    parentIds: [],
    subsidiaries: [],
    subsidiaryCount: null,
    totalFunding: null,
    latestFundingStage: null,
    latestFundingDate: null,
  },
  providerId: str(p._id),
  name: str(p.name),
  domain: domain(p.domain ?? p.website_url),
  industry: str(p.industry),
  employeeCount: count(p.employee_count ?? p.size),
  foundedYear: null,
  linkedinUrl: url(p.linkedin_url),
  description: str(p.description),
  annualRevenue:
    str(p.revenue_range) || count(p.revenue) !== null
      ? {
          amount: count(p.revenue),
          display: str(p.revenue_range),
          currency: null,
          basis: "provider_estimate",
          provider: "moltsets",
          observedAt: new Date().toISOString(),
        }
      : null,
  raw: p,
});
const rows = (envelope: MoltsetsEnvelope, operation: MoltsetsOperation) => {
  if (envelope.status === "not_found") return [];
  const data = envelope.results?.results;
  if (!Array.isArray(data) || !data.every(record))
    throw new MoltsetsError(502, "invalid_search_response", operation);
  return data;
};
export type MoltsetsPersonSearchQuery = PersonSearchQuery & {
  offset?: number;
  maxMatches?: number;
  requireEmployerMatch?: boolean;
  signal?: AbortSignal;
};
export type MoltsetsPersonSearchResult = PersonSearchResult & {
  people: MoltsetsPerson[];
  metadata: JsonRecord;
  recordsReturned: number;
};
/** Optional capabilities only. No activity method: Moltsets is a data provider. */
export const moltsetsSource = (options: MoltsetsOptions) => {
  const client = createMoltsetsClient(options);
  const source = {
    id: "moltsets",
    client,
    async searchPeople(
      query: MoltsetsPersonSearchQuery,
    ): Promise<MoltsetsPersonSearchResult> {
      const offset = query.offset ?? 0;
      if (!Number.isSafeInteger(offset) || offset < 0)
        throw new RangeError("Invalid offset");
      const limit = boundedLimit(query.limit);
      const maxMatches = query.maxMatches ?? limit;
      if (
        !Number.isSafeInteger(maxMatches) ||
        maxMatches < 1 ||
        maxMatches > limit
      )
        throw new RangeError("Invalid maxMatches");
      const employer = domain(query.domain);
      if (
        (query.domain && !employer) ||
        (query.requireEmployerMatch && !employer)
      )
        throw new TypeError("A valid employer domain is required");
      if (!employer && !query.company?.trim())
        throw new TypeError("Company or domain is required");
      const response = await client.searchPeople(
        {
          ...(employer
            ? { company_domain: employer }
            : { company: query.company }),
          ...(query.titles?.length ? { title: query.titles } : {}),
          limit,
          offset,
        },
        query.signal,
      );
      const returned = rows(response, "search_people");
      const people = returned
        .map(normalizePerson)
        .filter((p) => !employer || p.companyDomain === employer)
        .filter(
          (p) =>
            !query.requireEmployerMatch ||
            Boolean(p.name && p.title && p.company),
        )
        .slice(0, maxMatches);
      return {
        people,
        searchRequests: 1,
        revealsAttempted: 0,
        metadata: response.metadata,
        recordsReturned: returned.length,
      };
    },
    async enrichPerson(
      query: Parameters<NonNullable<EngagementSource["enrichPerson"]>>[0],
    ) {
      const employer = domain(query.domain);
      if (query.domain && !employer)
        throw new TypeError("Invalid employer domain");
      const result = query.linkedinUrl
        ? await client.reverseLinkedin(query.linkedinUrl)
        : query.email
          ? await client.reverseEmail(query.email)
          : query.name && employer
            ? await client.profileByName(query.name, employer)
            : null;
      if (!result || result.status === "not_found") return null;
      if (!result.results)
        throw new MoltsetsError(
          502,
          "invalid_profile_response",
          "reverse_linkedin_lookup",
        );
      const person = normalizePerson(result.results);
      return employer && person.companyDomain !== employer ? null : person;
    },
    async searchCompanies(
      query: Parameters<NonNullable<EngagementSource["searchCompanies"]>>[0],
    ) {
      const employer = domain(query.domain);
      if (query.domain && !employer)
        throw new TypeError("Invalid company domain");
      if (!employer && !query.name?.trim())
        throw new TypeError("Company name or domain is required");
      const limit = boundedLimit(query.limit ?? 5);
      const result = await client.searchCompanies(
        {
          ...(employer ? { domain: employer } : { query: query.name }),
          limit,
        },
        query.signal,
      );
      const returned = rows(result, "search_companies");
      return {
        companies: returned
          .map(normalizeCompany)
          .filter((c) => !employer || c.domain === employer)
          .slice(0, limit),
        searchRequests: 1,
        recordsReturned: returned.length,
        metadata: result.metadata,
      };
    },
  } satisfies EngagementSource & {
    client: ReturnType<typeof createMoltsetsClient>;
  };
  // Every call is recorded for `@absolutejs/engagement/health`.
  return watchEngagementSource({
    ...source,
    async enrichCompany(
      query: Parameters<NonNullable<EngagementSource["enrichCompany"]>>[0],
    ) {
      const expectedDomain = domain(query.domain ?? query.website);
      if (!expectedDomain) return null;
      const result = await source.searchCompanies({
        domain: expectedDomain,
        limit: 5,
        signal: query.signal,
      });
      return query.name
        ? selectCompanyIdentity(result.companies, query.name, expectedDomain)
        : result.companies.length === 1
          ? (result.companies[0] ?? null)
          : null;
    },
  });
};
