import { defineImplementation, defineManifest } from "@absolutejs/manifest";
import { Type } from "typebox";
import type { MoltsetsOptions } from "./index";

export const manifest = defineManifest<MoltsetsOptions>()({
  contract: 2,
  discovery: {
    audiences: ["agent-hosts", "application-developers"],
    intents: [
      "enrich a person with Moltsets",
      "enrich a company with Moltsets",
      "search people by role",
      "research company firmographics",
      "read Moltsets account usage",
    ],
    keywords: ["moltsets", "engagement", "enrichment", "outreach", "sales"],
    protocols: ["HTTPS"],
  },
  identity: {
    accent: "#5c4cff",
    category: "sales",
    description:
      "Moltsets-backed EngagementSource for person and company enrichment, role-based people search, and explicit account usage metadata.",
    docsUrl:
      "https://github.com/absolutejs/engagement-adapters/tree/main/moltsets",
    name: "@absolutejs/engagement-moltsets",
    tagline: "Connect Moltsets search and enrichment to your site.",
  },
  implements: [
    defineImplementation<MoltsetsOptions>()({
      contract: "engagement/source",
      factory: "moltsetsSource",
      from: "@absolutejs/engagement-moltsets",
      requires: {
        env: [
          {
            description: "Moltsets API key",
            docsUrl:
              "https://developer.moltsets.com/getting-started/authentication",
            key: "MOLTSETS_API_KEY",
            secret: true,
          },
        ],
        peers: [
          {
            name: "@absolutejs/engagement",
            range: ">=0.0.15 <0.1",
            reason:
              "Shared engagement contracts, rate-limit identity and health recording",
          },
        ],
      },
      settings: Type.Object({
        timeoutMs: Type.Optional(
          Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
        ),
      }),
      title: "Moltsets",
      wiring: {
        code: "moltsetsSource({ apiKey: ${env.MOLTSETS_API_KEY}, ...${settings} })",
        imports: [
          {
            from: "@absolutejs/engagement-moltsets",
            names: ["moltsetsSource"],
          },
        ],
      },
    }),
  ],
  settings: Type.Object({}),
  wiring: [],
});
