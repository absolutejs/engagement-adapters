import { beforeEach, expect, test } from "bun:test";
import {
  EngagementProviderError,
  PersonSearchPartialError,
  RateLimitError,
  watchEngagementSource,
  type EngagementSource,
} from "../src/index";
import {
  clearEngagementHealthLog,
  createEngagementHealthChecks,
} from "../src/health";
import { engagementHealthEvents } from "../src/healthLog";

const events = () =>
  engagementHealthEvents("providers").map(({ key, kind }) => [key, kind]);
const check = async () => {
  const [found] = createEngagementHealthChecks({ graceMs: 0 });
  if (!found) throw new Error("no check");
  return found.check();
};
const failing = (error: unknown) =>
  watchEngagementSource({
    id: "acme",
    enrichPerson: async () => {
      throw error;
    },
    extra: () => "kept",
  } satisfies EngagementSource & { extra: () => string });

beforeEach(clearEngagementHealthLog);

test("each provider method is recorded, a failure in the provider's terms", async () => {
  const credits = Object.assign(
    new EngagementProviderError("acme", 422, "/people"),
    {
      code: "BILLING.LIMIT.CREDITS_EXHAUSTED",
    },
  );
  const cases: [unknown, string][] = [
    [new EngagementProviderError("acme", 401, "/people"), "credentials"],
    [new EngagementProviderError("acme", 403, "/people"), "permission"],
    [credits, "quota"],
    [new RateLimitError("acme"), "busy"],
    [new EngagementProviderError("acme", 503, "/people"), "down"],
    [
      new EngagementProviderError("acme", 502, "invalid /people response"),
      "protocol",
    ],
    [new DOMException("The operation timed out.", "TimeoutError"), "timeout"],
    [new TypeError("fetch failed"), "down"],
    [
      new PersonSearchPartialError(
        {
          people: [],
          revealsAttempted: 2,
          revealsConfirmed: 1,
          searchRequests: 1,
        },
        new EngagementProviderError("acme", 401, "reveal"),
      ),
      "credentials",
    ],
  ];
  for (const [error, kind] of cases) {
    clearEngagementHealthLog();
    await expect(
      failing(error).enrichPerson!({ email: "PRIVATE@x.test" }),
    ).rejects.toBe(error);
    expect(events()).toEqual([["acme:enrichPerson", kind]]);
  }
});

test("other properties are kept, and wrapping twice records once", async () => {
  const source = watchEngagementSource({
    id: "acme",
    enrichPerson: async () => null,
    extra: () => "kept",
  });
  expect(source.extra()).toBe("kept");
  await watchEngagementSource(source).enrichPerson({});
  expect(events()).toEqual([["acme:enrichPerson", "success"]]);
});

test("exhausted credits fail at once, naming nothing private", async () => {
  const credits = Object.assign(
    new EngagementProviderError("acme", 422, "/people"),
    {
      code: "BILLING.LIMIT.CREDITS_EXHAUSTED",
    },
  );
  await failing(credits).enrichPerson!({ email: "PRIVATE@x.test" }).catch(
    () => {},
  );
  const result = await check();
  expect(result.status).toBe("fail");
  expect(result.message).toBe(
    "Sales-engagement provider requests failed: its credits are used up",
  );
  expect(result.observed?.failing).toEqual(["acme:enrichPerson"]);
  expect(JSON.stringify(result)).not.toContain("PRIVATE");
});

test("the caller's own mistakes and abort aren't recorded", async () => {
  await expect(
    failing(new RangeError("bad limit")).enrichPerson!({}),
  ).rejects.toThrow();
  const controller = new AbortController();
  controller.abort();
  const source = watchEngagementSource({
    id: "acme",
    enrichCompany: async () => {
      throw new DOMException("aborted", "AbortError");
    },
  });
  await expect(
    source.enrichCompany({ domain: "x.test", signal: controller.signal }),
  ).rejects.toThrow();
  expect(events()).toEqual([]);
});
