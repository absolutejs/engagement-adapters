import { test, expect } from "bun:test";
import {
  createMoltsetsClient,
  moltsetsSource,
  MoltsetsError,
  MoltsetsRateLimitError,
} from "../src";
const person = {
  full_name: "Jane Example",
  title: "CEO",
  company: { name: "Example", domain: "example.com" },
  business_email: "jane@example.com",
  business_email_risk_score: "A",
  business_email_validated_at: "2026-11-01",
  linkedin_url: "https://linkedin.com/in/jane-example",
};
const success = (results: unknown) =>
  Response.json({ status: "ok", results, metadata: { records: 2 } });
test("authentication, plan and server failures never become empty contact lists or retries", async () => {
  for (const status of [401, 403, 500, 503]) {
    let calls = 0;
    const source = moltsetsSource({
      apiKey: "fixture",
      fetch: (async () => {
        calls++;
        return Response.json(
          { error: { code: "internal_error", message: "secret" } },
          { status },
        );
      }) as typeof fetch,
    });
    await expect(
      source.searchPeople({ domain: "example.com" }),
    ).rejects.toBeInstanceOf(MoltsetsError);
    expect(calls).toBe(1);
  }
});
test("transport failure after sending remains unknown and is not repeated", async () => {
  let calls = 0;
  const client = createMoltsetsClient({
    apiKey: "fixture",
    fetch: (async () => {
      calls++;
      throw Error("credential secret");
    }) as typeof fetch,
  });
  await expect(client.getAccount()).rejects.toHaveProperty(
    "code",
    "transport_outcome_unknown",
  );
  expect(calls).toBe(1);
});
test("timeout aborts the transport with an unknown billing outcome", async () => {
  let calls = 0;
  const client = createMoltsetsClient({
    apiKey: "fixture",
    timeoutMs: 10,
    fetch: ((_u, init) => {
      calls++;
      return new Promise((_resolve, reject) => {
        init!.signal!.addEventListener(
          "abort",
          () => reject(init!.signal!.reason),
          { once: true },
        );
      });
    }) as typeof fetch,
  });
  await expect(client.getAccount()).rejects.toHaveProperty(
    "code",
    "transport_outcome_unknown",
  );
  expect(calls).toBe(1);
});
test("cancellation during a request is retained without retry", async () => {
  const controller = new AbortController();
  let calls = 0;
  const client = createMoltsetsClient({
    apiKey: "fixture",
    fetch: ((_u, init) => {
      calls++;
      return new Promise((_resolve, reject) => {
        init!.signal!.addEventListener(
          "abort",
          () => reject(init!.signal!.reason),
          { once: true },
        );
        controller.abort();
      });
    }) as typeof fetch,
  });
  await expect(client.getAccount(controller.signal)).rejects.toHaveProperty(
    "name",
    "AbortError",
  );
  expect(calls).toBe(1);
});
test("HTTP Retry-After survives rate limiting without consuming another request", async () => {
  let calls = 0;
  const client = createMoltsetsClient({
    apiKey: "fixture",
    fetch: (async () => {
      calls++;
      return Response.json(
        { error: { code: "search_concurrency_exceeded" } },
        { status: 429, headers: { "Retry-After": "13" } },
      );
    }) as typeof fetch,
  });
  try {
    await client.getAccount();
    throw Error("expected failure");
  } catch (e) {
    expect(e).toBeInstanceOf(MoltsetsRateLimitError);
    expect((e as MoltsetsRateLimitError).retryAfterSeconds).toBe(13);
  }
  expect(calls).toBe(1);
});
test("a non-JSON response is a provider error rather than an empty search", async () => {
  const source = moltsetsSource({
    apiKey: "fixture",
    fetch: (async () =>
      new Response("<html>maintenance</html>", {
        status: 502,
      })) as typeof fetch,
  });
  await expect(
    source.searchPeople({ domain: "example.com" }),
  ).rejects.toHaveProperty("code", "invalid_response");
});
test("rejected results still retain original quota counts and metadata", async () => {
  const source = moltsetsSource({
    apiKey: "fixture",
    fetch: (async () =>
      success({
        results: [
          { ...person, company: { name: "Other", domain: "other.com" } },
          { ...person, company: null },
        ],
      })) as typeof fetch,
  });
  const result = await source.searchPeople({
    domain: "example.com",
    requireEmployerMatch: true,
  });
  expect(result.people).toEqual([]);
  expect(result.recordsReturned).toBe(2);
  expect(result.metadata.records).toBe(2);
});
test("known-person enrichment rejects a different current employer", async () => {
  const source = moltsetsSource({
    apiKey: "fixture",
    fetch: (async () =>
      success({
        ...person,
        company: { name: "Other", domain: "other.com" },
      })) as typeof fetch,
  });
  expect(
    await source.enrichPerson({
      linkedinUrl: person.linkedin_url,
      domain: "example.com",
    }),
  ).toBeNull();
});
test("ambiguous company records do not become invented company intelligence", async () => {
  const source = moltsetsSource({
    apiKey: "fixture",
    fetch: (async () =>
      success({
        results: [
          { name: "Example A", domain: "example.com" },
          { name: "Example B", domain: "example.com" },
        ],
      })) as typeof fetch,
  });
  expect(await source.enrichCompany({ domain: "example.com" })).toBeNull();
});
test("JSON storage round trip retains provenance and email risk separately", async () => {
  const source = moltsetsSource({
    apiKey: "fixture",
    fetch: (async () =>
      success({
        results: [{ ...person, business_email_risk_score: "C" }],
      })) as typeof fetch,
  });
  const result = JSON.parse(
    JSON.stringify(await source.searchPeople({ domain: "example.com" })),
  );
  expect(result.people[0].businessEmailRisk).toBe("C");
  expect(result.people[0].businessEmailValidatedAt).toBe("2026-11-01");
  expect(result.people[0].raw.company.domain).toBe("example.com");
  expect(result.revealsAttempted).toBe(0);
});
