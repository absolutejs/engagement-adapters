import { beforeEach, expect, test } from "bun:test";
import { clearEngagementHealthLog } from "@absolutejs/engagement/health";
import { moltsetsSource } from "../src/index";

const events = async () =>
  (await import("../../core/src/healthLog")).engagementHealthEvents("providers").map(({ key, kind }) => [key, kind]);
beforeEach(clearEngagementHealthLog);

test("moltsetsSource records each call; a timeout keeps its cause", async () => {
  const source = moltsetsSource({
    apiKey: "test-key",
    fetch: (async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    }) as unknown as typeof fetch,
  });
  await expect(source.searchPeople({ domain: "example.com" })).rejects.toMatchObject({
    code: "transport_outcome_unknown",
  });
  expect(await events()).toEqual([["moltsets:searchPeople", "timeout"]]);
});
