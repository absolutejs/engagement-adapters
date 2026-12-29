import { expect, test } from "bun:test";
import { apolloSource } from "../src/index";
const activity = (id: string, sent_at: string) => ({ id, sent_at });
const rows = [
  activity("early", "2026-01-01T01:30:00+02:00"),
  activity("same", "2025-12-31T19:00:00-05:00"),
  activity("later", "2026-01-01T00:30:00.000Z"),
  activity("unknown", "invalid"),
];
const source = apolloSource({
  apiKey: "fixture",
  fetchImpl: async () => Response.json({ emailer_messages: rows }),
});
test("filter activity instants across offsets and include the exact lower bound", async () => {
  const items = await source.listActivities!({ since: "2026-01-01T00:00:00Z" });
  expect(items.map((x) => x.id)).toEqual(["same", "later"]);
});
test("bound an oversized activity response", async () => {
  expect(await source.listActivities!({ limit: 1 })).toHaveLength(1);
});
test("empty activity budget performs no request", async () => {
  let calls = 0;
  const limited = apolloSource({
    apiKey: "fixture",
    fetchImpl: async () => {
      calls++;
      return Response.json({ emailer_messages: [] });
    },
  });
  expect(await limited.listActivities!({ limit: 0 })).toEqual([]);
  expect(calls).toBe(0);
});
for (const method of ["searchCompanies", "enrichCompany"] as const) {
  test(method + " honors cancellation during the request", async () => {
    const c = new AbortController();
    const stopped = apolloSource({
      apiKey: "fixture",
      fetchImpl: async () => {
        c.abort(new Error("cancelled"));
        return Response.json({ organizations: [], organization: null });
      },
    });
    await expect(
      stopped[method]!({ domain: "example.test", signal: c.signal }),
    ).rejects.toThrow("cancelled");
  });
}
test("reject invalid budgets and dates before fetching", async () => {
  let calls = 0;
  const s = apolloSource({
    apiKey: "fixture",
    fetchImpl: async () => {
      calls++;
      return Response.json({});
    },
  });
  for (const query of [{ limit: -1 }, { limit: 0.5 }, { since: "bad" }])
    await expect(s.listActivities!(query)).rejects.toThrow(RangeError);
  expect(calls).toBe(0);
});
