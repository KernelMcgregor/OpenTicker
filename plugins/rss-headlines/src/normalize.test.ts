import type { Feed } from "@openticker/plugin-sdk";
import { describe, expect, it } from "vitest";
import ap from "../../../fixtures/rss-headlines/ap-2026-12-06.feed.json" with { type: "json" };
import bbc from "../../../fixtures/rss-headlines/bbc-2026-12-06.feed.json" with { type: "json" };
import npr from "../../../fixtures/rss-headlines/npr-2026-12-06.feed.json" with { type: "json" };
import politics from "../../../fixtures/rss-headlines/politics-2026-12-06.feed.json" with {
  type: "json",
};
import top from "../../../fixtures/rss-headlines/top-2026-12-06.feed.json" with { type: "json" };
import manifest from "../plugin.json" with { type: "json" };
import { ageText, type FeedResult, normalize, type Options, similar } from "./normalize";

/** Shortly after the fixtures were recorded. */
const NOW = Date.UTC(2026, 11, 6, 10, 0);
const HOUR = 3_600_000;
const defaults = manifest.configSchema.default.feeds;
const OPTIONS: Options = { now: NOW, maxAgeMs: 12 * HOUR, maxItems: 40 };

const recorded: readonly FeedResult[] = [top, ap, npr, bbc, politics].map((feed, i) => ({
  feed: defaults[i] as FeedResult["feed"],
  parsed: feed as Feed,
}));

type Entry = Feed["entries"][number];
const entry = (
  id: string,
  title: string,
  extra: { readonly [K in keyof Entry]?: Entry[K] | undefined } = {},
): Entry => {
  const merged = { id, title, link: `https://example.com/${id}`, published: NOW - HOUR, ...extra };
  return Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== undefined)) as Entry;
};
const feedOf = (tag: string, ...entries: Feed["entries"]): FeedResult => ({
  feed: { tag, url: `https://example.com/${tag}.xml` },
  parsed: { entries },
});

describe("normalize", () => {
  it("turns the recorded default feeds into tagged, categorized headlines", () => {
    const items = normalize(recorded, OPTIONS);
    expect(items).toHaveLength(40);
    for (const item of items) {
      expect(item.kind).toBe("headline");
      if (item.kind !== "headline") continue;
      expect(["TOP", "AP", "NPR", "BBC", "POLITICS"]).toContain(item.feed);
      expect(item.title.length).toBeGreaterThan(0);
      expect(item.url).toMatch(/^https:\/\//);
      expect(item.age).toMatch(/^\d+[MHD]$/);
      expect(item.source).toBe("rss-headlines");
      expect(item.updatedAt).toBe(NOW);
    }
    const first = items[0];
    expect(first).toMatchObject({ feed: "TOP", category: "top" });
    expect(items.find((item) => item.kind === "headline" && item.feed === "BBC")).toMatchObject({
      category: "world",
    });
  });

  it("drops Google News' ' - Publisher' suffix, but only from Google News feeds", () => {
    const items = normalize(recorded, OPTIONS);
    const apTitles = items.flatMap((i) =>
      i.kind === "headline" && i.feed === "AP" ? [i.title] : [],
    );
    expect(apTitles.length).toBeGreaterThan(0);
    expect(apTitles.some((t) => t.endsWith(" - AP News"))).toBe(false);
    const own = normalize([feedOf("X", entry("1", "Peace talks - day two"))], OPTIONS);
    expect(own[0]).toMatchObject({ title: "Peace talks - day two" });
  });

  it("mixes the feeds round-robin, so one busy feed can't fill the ticker", () => {
    const busy = feedOf(
      "BUSY",
      ...Array.from({ length: 10 }, (_, i) => entry(`b${i}`, `Busy story ${i} here`)),
    );
    const quiet = feedOf("QUIET", entry("q1", "A quiet story"), entry("q2", "Another quiet one"));
    const tags = normalize([busy, quiet], OPTIONS).map((i) => i.kind === "headline" && i.feed);
    expect(tags.slice(0, 5)).toEqual(["BUSY", "QUIET", "BUSY", "QUIET", "BUSY"]);
    expect(tags).toHaveLength(12);
  });

  it("shows a story carried by two feeds once, from the first feed", () => {
    const a = feedOf("AP", entry("a", "Senate passes the spending bill after a long night"));
    const b = feedOf("NPR", entry("n", "Senate passes the spending bill after long night!"));
    const items = normalize([a, b], OPTIONS);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ feed: "AP" });
  });

  it("drops stories older than the age limit and keeps undated ones without an age", () => {
    const items = normalize(
      [
        feedOf(
          "X",
          entry("old", "An old story", { published: NOW - 13 * HOUR }),
          entry("new", "A new story", { published: NOW - 5 * 60_000 }),
          entry("undated", "A story without a date", { published: undefined }),
        ),
      ],
      OPTIONS,
    );
    expect(items.map((i) => i.kind === "headline" && [i.title, i.age])).toEqual([
      ["A new story", "5M"],
      ["A story without a date", undefined],
    ]);
  });

  it("caps the number of items", () => {
    expect(normalize(recorded, { ...OPTIONS, maxItems: 7 })).toHaveLength(7);
  });

  it("keeps only http(s) links and text the core could have missed", () => {
    const items = normalize(
      [
        feedOf(
          "X",
          entry("1", `${"A".repeat(10_000)}`, { link: "javascript:alert(1)" }),
          entry("2", "Fine", { link: "ftp://example.com/x" }),
        ),
      ],
      OPTIONS,
    );
    expect(items[0]).not.toHaveProperty("url");
    expect(items[1]).not.toHaveProperty("url");
    expect(items[0]?.kind === "headline" && items[0].title.length).toBeLessThanOrEqual(300);
  });

  it("gives each story a stable id", () => {
    const once = normalize(recorded, OPTIONS).map((i) => i.id);
    expect(normalize(recorded, { ...OPTIONS, now: NOW + 60_000 }).map((i) => i.id)).toEqual(once);
    expect(new Set(once).size).toBe(once.length);
  });
});

describe("similar", () => {
  it("compares normalized words", () => {
    expect(
      similar("Fed holds rates steady, signals cuts", "FED HOLDS RATES STEADY; SIGNALS CUTS"),
    ).toBe(true);
    expect(similar("Fed holds rates steady", "Fed raises rates sharply")).toBe(false);
  });
});

describe("ageText", () => {
  it("says minutes, then hours, then days", () => {
    expect(ageText(30_000)).toBe("0M");
    expect(ageText(59 * 60_000)).toBe("59M");
    expect(ageText(3 * HOUR)).toBe("3H");
    expect(ageText(50 * HOUR)).toBe("2D");
  });
});
