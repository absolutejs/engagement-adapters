import { expect, test } from "bun:test";
import {
  createMoltsetsClient,
  moltsetsSource,
  MoltsetsRateLimitError,
} from "../src";
const transport = (reply: () => Response) => ({
  apiKey: "fixture",
  fetch: (async () => reply()) as typeof fetch,
});
const success = (results: unknown) => Response.json({ status: "ok", results });
test("cap normalized companies and preserve unfiltered record count", async () => {
  const source = moltsetsSource(
    transport(() =>
      success({
        results: [
          { domain: "other.test" },
          { domain: "example.test" },
          { domain: "example.test" },
        ],
      }),
    ),
  );
  const result = await source.searchCompanies({
    domain: "example.test",
    limit: 1,
  });
  expect(result.recordsReturned).toBe(3);
  expect(result.companies).toHaveLength(1);
});
test("blank provider values do not invent zero employees or revenue", async () => {
  const source = moltsetsSource(
    transport(() =>
      success({
        results: [
          { name: "Example", employee_count: " ", revenue: "  " },
          { name: "Zero", employee_count: 0, revenue: "0" },
        ],
      }),
    ),
  );
  const { companies } = await source.searchCompanies({ name: "Example" });
  expect(companies[0]?.employeeCount).toBeNull();
  expect(companies[0]?.annualRevenue).toBeNull();
  expect(companies[1]?.employeeCount).toBe(0);
  expect(companies[1]?.annualRevenue?.amount).toBe(0);
});
test("a status array cannot produce a successful envelope", async () => {
  const client = createMoltsetsClient(
    transport(() => Response.json({ status: ["ok"], results: {} })),
  );
  await expect(client.getAccount()).rejects.toHaveProperty(
    "code",
    "invalid_response",
  );
});
test("plain text throttling preserves rate classification and retry timing", async () => {
  const client = createMoltsetsClient(
    transport(
      () =>
        new Response("private", {
          status: 429,
          headers: { "Retry-After": "12" },
        }),
    ),
  );
  const error = await client.getAccount().catch((e) => e);
  expect(error).toBeInstanceOf(MoltsetsRateLimitError);
  expect(error.retryAfterSeconds).toBe(12);
});
test("late cancellation takes precedence over a successful transport", async () => {
  const c = new AbortController();
  const client = createMoltsetsClient(
    transport(() => {
      c.abort(new Error("cancelled"));
      return success({});
    }),
  );
  await expect(client.getAccount(c.signal)).rejects.toThrow("cancelled");
});
