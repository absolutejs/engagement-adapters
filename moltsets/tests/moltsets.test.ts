import { describe, test, expect } from "bun:test";
import {
  createMoltsetsClient,
  moltsetsSource,
  MoltsetsError,
  MoltsetsRateLimitError,
} from "../src";
const person = {
  full_name: "Jane Example",
  first_name: "Jane",
  title: "CEO",
  business_email: "jane@example.com",
  business_email_risk_score: "A",
  company: { name: "Example", domain: "example.com" },
  linkedin_url: "linkedin.com/in/jane-example",
};
const fixture = (payload: unknown, status = 200, headers = {}) => ({
  apiKey: "test-key",
  fetch: (async () =>
    Response.json(payload, { status, headers })) as typeof fetch,
});
const success = (results: unknown, metadata = {}) => ({
  status: "ok",
  results,
  metadata,
});
describe("Moltsets adapter", () => {
  test("one people search, no reveals, required headers, original metadata", async () => {
    const calls: { input: string; init?: RequestInit }[] = [];
    const observations: unknown[] = [];
    const source = moltsetsSource({
      apiKey: "test-key",
      onResponse: (o) => observations.push(o),
      fetch: (async (input, init) => {
        calls.push({ input: String(input), init });
        return Response.json(
          success({ results: [person], total: 1 }, { tokens_used: 1 }),
        );
      }) as typeof fetch,
    });
    const result = await source.searchPeople({
      domain: "https://www.example.com/about",
      titles: ["CEO"],
      limit: 2,
    });
    expect(result.people[0]?.companyDomain).toBe("example.com");
    expect(result.people[0]?.emails).toEqual(["jane@example.com"]);
    expect(result.revealsAttempted).toBe(0);
    expect(result.recordsReturned).toBe(1);
    expect(result.metadata.tokens_used).toBe(1);
    expect(calls).toHaveLength(1);
    expect(observations).toHaveLength(1);
    expect(calls[0]?.input).toEndWith("/search_people");
    expect(new Headers(calls[0]?.init?.headers).get("User-Agent")).toBeTruthy();
    expect(JSON.parse(calls[0]?.init?.body as string).company_domain).toBe(
      "example.com",
    );
    expect("listActivities" in source).toBe(false);
  });
  test("filters wrong employers without rewriting their domain", async () => {
    const r = await moltsetsSource(
      fixture(
        success({
          results: [
            person,
            { ...person, company: { name: "Other", domain: "other.com" } },
          ],
        }),
      ),
    ).searchPeople({ domain: "example.com" });
    expect(r.people).toHaveLength(1);
    expect(r.recordsReturned).toBe(2);
  });
  test("normal not_found remains empty; malformed success throws", async () => {
    expect(
      (
        await moltsetsSource(
          fixture({ status: "not_found", results: null }),
        ).searchPeople({ domain: "example.com" })
      ).people,
    ).toEqual([]);
    await expect(
      moltsetsSource(fixture(success({ people: [] }))).searchPeople({
        domain: "example.com",
      }),
    ).rejects.toBeInstanceOf(MoltsetsError);
  });
  test("preserves quota retry timing and does not retry", async () => {
    let calls = 0;
    const c = createMoltsetsClient({
      apiKey: "test",
      fetch: (async () => {
        calls++;
        return Response.json(
          {
            error: { code: "fair_use_limit_exceeded" },
            metadata: { retry_after: 400 },
          },
          { status: 429 },
        );
      }) as typeof fetch,
    });
    try {
      await c.getAccount();
      throw Error("expected failure");
    } catch (e) {
      expect(e).toBeInstanceOf(MoltsetsRateLimitError);
      expect((e as MoltsetsRateLimitError).retryAfterSeconds).toBe(400);
    }
    expect(calls).toBe(1);
  });
  test("errors never echo response secrets; 404 is not a miss", async () => {
    const c = createMoltsetsClient(
      fixture({ error: { code: "test-key", message: "test-key" } }, 404),
    );
    try {
      await c.getAccount();
      throw Error("expected");
    } catch (e) {
      expect(String(e)).not.toContain("test-key");
      expect(e).toBeInstanceOf(MoltsetsError);
    }
  });
  test("suppresses D, preserves unknown/catch-all grades, never promotes personal emails", async () => {
    for (const grade of ["D", "C", undefined]) {
      const r = await moltsetsSource(
        fixture(
          success({
            ...person,
            business_email_risk_score: grade,
            personal_email: "private@example.net",
          }),
        ),
      ).enrichPerson({ linkedinUrl: "https://linkedin.com/in/jane-example" });
      expect(r?.businessEmailRisk).toBe(grade ?? null);
      expect(r?.emails).toEqual(grade === "D" ? [] : ["jane@example.com"]);
    }
    const r = await moltsetsSource(
      fixture(
        success({
          ...person,
          business_email: null,
          personal_email: "private@example.net",
        }),
      ),
    ).enrichPerson({ name: "Jane Example", domain: "example.com" });
    expect(r?.emails).toEqual([]);
  });
  test("company revenue range never becomes invented precise revenue/currency", async () => {
    const source = moltsetsSource(
      fixture(
        success({
          results: [
            {
              name: "Example",
              domain: "example.com",
              revenue_range: "$1M - $5M",
              employee_count: "12",
            },
          ],
        }),
      ),
    );
    const r = await source.enrichCompany({
      name: "Example",
      domain: "example.com",
    });
    expect(r?.annualRevenue?.amount).toBeNull();
    expect(r?.annualRevenue?.currency).toBeNull();
    expect(r?.employeeCount).toBe(12);
    expect(
      await source.enrichCompany({ name: "Different", domain: "example.com" }),
    ).toBeNull();
  });
  test("validates bounds before making a request", async () => {
    const source = moltsetsSource({
      apiKey: "test",
      fetch: (async () => {
        throw Error("should not run");
      }) as typeof fetch,
    });
    await expect(
      source.searchPeople({ domain: "example.com", limit: 26 }),
    ).rejects.toBeInstanceOf(RangeError);
    await expect(
      source.searchPeople({ domain: "example.com", limit: 2, maxMatches: 3 }),
    ).rejects.toBeInstanceOf(RangeError);
    await expect(source.searchPeople({})).rejects.toBeInstanceOf(TypeError);
  });
  test("account usage calls send exact documented endpoints", async () => {
    const paths: string[] = [];
    const c = createMoltsetsClient({
      apiKey: "test",
      fetch: (async (input) => {
        paths.push(String(input).split("/").at(-1)!);
        return Response.json(success({}));
      }) as typeof fetch,
    });
    await c.getAccount();
    await c.getBilling();
    await c.getUsage();
    expect(paths).toEqual(["get_account", "get_billing", "get_usage"]);
  });
  test("reverse email hash-shaped fields are never emitted as email addresses", async () => {
    const r = await moltsetsSource(
      fixture(
        success({
          first_name: "Jane",
          last_name: "Example",
          current_company: "Example",
          current_company_url: "https://example.com",
          work_email_confirmed: "a4cd87c390c98385297fbe9250XXXXX",
        }),
      ),
    ).enrichPerson({ email: "jane@example.com", domain: "example.com" });
    expect(r?.name).toBe("Jane Example");
    expect(r?.emails).toEqual([]);
  });
  test("cancellation before a call spends no request", async () => {
    const c = createMoltsetsClient({
      apiKey: "test",
      fetch: (async () => {
        throw Error("should not run");
      }) as typeof fetch,
    });
    await expect(c.getAccount(AbortSignal.abort())).rejects.toHaveProperty(
      "name",
      "AbortError",
    );
  });
});

test("company observations preserve provenance and unknown intelligence fields", async () => {
  const source = moltsetsSource(
    fixture(
      success({
        results: [
          {
            name: "Example",
            domain: "example.com",
            city: "London",
            country: "United Kingdom",
            industry: "Technology",
          },
        ],
      }),
    ),
  );
  const result = await source.enrichCompany({ domain: "example.com" });
  expect(result?.intelligence?.provider).toBe("moltsets");
  expect(result?.intelligence?.location).toBe("London, United Kingdom");
  expect(result?.intelligence?.parent).toBeNull();
  expect(result?.intelligence?.subsidiaryCount).toBeNull();
});
test("dedicated business email is explicit and preserves grade and date", async () => {
  const calls: string[] = [];
  const client = createMoltsetsClient({
    apiKey: "test",
    fetch: (async (input) => {
      calls.push(String(input));
      return Response.json(
        success({
          email: "jane@example.com",
          risk_score: "C",
          last_validated_at: "2026-11-01",
        }),
      );
    }) as typeof fetch,
  });
  const result = await client.businessEmail(
    "https://linkedin.com/in/jane-example",
  );
  expect(calls).toHaveLength(1);
  expect(calls[0]).toEndWith("/linkedin_to_business_email");
  expect(result.results?.risk_score).toBe("C");
  expect(result.results?.last_validated_at).toBe("2026-11-01");
});

test("search continuation passes offset and rejects invalid cursors before a request", async () => {
  const bodies: Record<string, unknown>[] = [];
  const source = moltsetsSource({
    apiKey: "fixture",
    fetch: (async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return Response.json(success({ results: [person] }));
    }) as typeof fetch,
  });
  await source.searchPeople({ domain: "example.com", offset: 16, limit: 8 });
  expect(bodies[0]?.offset).toBe(16);
  await expect(
    source.searchPeople({ domain: "example.com", offset: -1 }),
  ).rejects.toThrow("Invalid offset");
  expect(bodies).toHaveLength(1);
});
