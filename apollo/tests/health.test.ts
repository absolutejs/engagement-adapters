import { beforeEach, expect, test } from "bun:test";
import { clearEngagementHealthLog } from "@absolutejs/engagement/health";
import { apolloSource } from "../src/index";

const events = async () =>
  (await import("../../core/src/healthLog")).engagementHealthEvents("providers").map(({ key, kind }) => [key, kind]);
beforeEach(clearEngagementHealthLog);

test("apolloSource records each call for engagement health", async () => {
  const refused = apolloSource({
    apiKey: "test-key",
    fetchImpl: async () => new Response("{}", { status: 401, headers: { "content-type": "application/json" } }),
  });
  await expect(refused.enrichPerson?.({ email: "person@example.com" })).rejects.toThrow();
  expect(await events()).toEqual([["apollo:enrichPerson", "credentials"]]);
});
