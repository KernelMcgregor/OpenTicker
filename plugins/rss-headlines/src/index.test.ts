import { HttpError } from "@openticker/plugin-sdk";
import { fakeContext } from "@openticker/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import missing from "../../../fixtures/rss-headlines/error-not-found-2026-12-06.feed.json" with {
  type: "json",
};
import npr from "../../../fixtures/rss-headlines/npr-2026-12-06.feed.json" with { type: "json" };
import manifest from "../plugin.json" with { type: "json" };
import headlines, { type HeadlinesConfig } from "./index";

const NOW = Date.UTC(2026, 11, 6, 10, 0);
const NPR = "https://feeds.npr.org/1001/rss.xml";
const GONE = "https://feeds.npr.org/999999999/rss.xml";

describe("rss-headlines plugin", () => {
  it("matches its plugin.json, whose default feeds are all on declared hosts", () => {
    expect(headlines.id).toBe(manifest.id);
    expect(manifest.minRefreshMs).toBeGreaterThanOrEqual(300_000);
    for (const feed of manifest.configSchema.default.feeds) {
      expect(manifest.hosts).toContain(/^https:\/\/([^/?#]+)/.exec(feed.url)?.[1]);
    }
  });

  it("fetches each feed through ctx.http.getFeed", async () => {
    const ctx = fakeContext({ responses: { [NPR]: npr }, now: NOW });
    const result = await headlines.fetch(ctx, {
      feeds: [{ tag: "NPR", url: NPR, category: "us" }],
    });
    expect(ctx.requests).toEqual([{ url: NPR, as: "feed" }]);
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items[0]).toMatchObject({ kind: "headline", feed: "NPR", category: "us" });
  });

  it("still shows the other feeds when one fails, with a warning", async () => {
    const BROKEN = "https://feeds.npr.org/broken.xml";
    const ctx = fakeContext({
      responses: {
        [NPR]: npr,
        // How the core reports the recorded 404, and a body that isn't a feed.
        [GONE]: new HttpError("status", "HTTP 404", 404),
        [BROKEN]: missing,
      },
      now: NOW,
    });
    const result = await headlines.fetch(ctx, {
      feeds: [
        { tag: "GONE", url: GONE },
        { tag: "BROKEN", url: BROKEN },
        { tag: "NPR", url: NPR },
      ],
    });
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items.every((item) => item.kind === "headline" && item.feed === "NPR")).toBe(
      true,
    );
    expect(ctx.warnings).toEqual(["GONE: status", "BROKEN: invalid-response"]);
  });

  it("fails when every feed fails, so the core backs off", async () => {
    const ctx = fakeContext({
      responses: { [GONE]: missing, [NPR]: new HttpError("status", "HTTP 503", 503) },
      now: NOW,
    });
    await expect(
      headlines.fetch(ctx, {
        feeds: [
          { tag: "A", url: GONE },
          { tag: "B", url: NPR },
        ],
      }),
    ).rejects.toMatchObject({ name: "HttpError" });
  });

  it("ignores bad feed entries and a malformed config", async () => {
    const ctx = fakeContext({ responses: { [NPR]: npr }, now: NOW });
    const result = await headlines.fetch(ctx, {
      feeds: [
        { tag: "", url: NPR },
        { tag: "FILE", url: "file:///etc/passwd" },
        null,
        { tag: "npr feed that is long", url: NPR, category: "gossip" },
      ],
    } as unknown as HeadlinesConfig);
    expect(ctx.requests.map((r) => r.url)).toEqual([NPR]);
    expect(result.items[0]).toMatchObject({ feed: "NPR FEED T" });
    expect(result.items[0]).not.toHaveProperty("category");
    for (const config of [{}, { feeds: "x" }, null]) {
      expect((await headlines.fetch(ctx, config as unknown as HeadlinesConfig)).items).toEqual([]);
    }
  });
});
