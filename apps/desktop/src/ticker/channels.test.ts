import type { ChannelConfig, TickerItem } from "@openticker/core/types";
import { describe, expect, it } from "vitest";
import { boardChannels } from "./channels";

const item = (id: string, source: string, group?: string): TickerItem => ({
  id,
  source,
  ...(group === undefined ? {} : { group }),
  updatedAt: 1,
  kind: "text",
  text: id,
});

const items: Record<string, TickerItem[]> = {
  clocks: [item("c1", "clocks")],
  "rss-headlines": [item("h1", "rss-headlines")],
  // As the scores plugin sends them: league by league, in config.json's order.
  scores: [
    item("ncaaf1", "scores", "NCAAF"),
    item("nfl1", "scores", "NFL"),
    item("nfl2", "scores", "NFL"),
    item("xfl1", "scores", "XFL LEAGUE"),
    item("ser1", "scores", "Série A"),
    item("loose", "scores"),
  ],
};
const store = { itemsOf: (source: string) => items[source] ?? [] };

const config = (source: string, label: string, color = "#F0F0F5"): ChannelConfig => ({
  source,
  label,
  short: label.slice(0, 4),
  color,
});

describe("boardChannels", () => {
  it("plays the core's channels in its order, each with its source's items", () => {
    const stale = new Set<TickerItem>();
    const got = boardChannels(
      [config("rss-headlines", "NEWS"), config("clocks", "TIMES", "#BE96FF")],
      store,
      stale,
    );
    expect(got.map((c) => [c.key, c.label, c.short, c.color])).toEqual([
      ["rss-headlines", "NEWS", "NEWS", [0xf0, 0xf0, 0xf5]],
      ["clocks", "TIMES", "TIME", [0xbe, 0x96, 0xff]],
    ]);
    expect(got[1]?.items).toBe(items.clocks);
    expect(got[1]?.stale).toBe(stale);
  });

  it("keeps a channel with no items yet (the view skips it) and drops a repeated source", () => {
    const got = boardChannels(
      [config("weather", "WEATHER"), config("clocks", "TIMES"), config("clocks", "AGAIN")],
      store,
      new Set(),
    );
    expect(got.map((c) => [c.key, c.label, c.items.length])).toEqual([
      ["weather", "WEATHER", 0],
      ["clocks", "TIMES", 1],
    ]);
  });

  it("reads a bad color as white and lifts a dark one so it shows on black", () => {
    const [bad, dark] = boardChannels(
      [config("clocks", "TIMES", "lavender"), config("rss-headlines", "NEWS", "#000080")],
      store,
      new Set(),
    );
    expect(bad?.color).toEqual([0xf0, 0xf0, 0xf5]);
    expect(dark?.color).toEqual([0, 0, 200]);
  });

  describe("a source that labels its groups: one channel per league (ADR 0032)", () => {
    const scores: ChannelConfig = {
      ...config("scores", "SCORES", "#F0F0F5"),
      groups: [
        { group: "NFL", label: "NFL", short: "NFL", color: "#FF463C" },
        { group: "NCAAF", label: "NCAAF", short: "CFB", color: "#FFD600" },
        { group: "NHL", label: "NHL", short: "NHL", color: "#C8C8D7" },
      ],
    };

    it("plays each group as its own channel, in the order its items come, with its label", () => {
      const stale = new Set<TickerItem>();
      const got = boardChannels([config("clocks", "TIMES"), scores], store, stale);
      expect(got.map((c) => [c.key, c.label, c.short, c.color, c.items.map((i) => i.id)])).toEqual([
        ["clocks", "TIMES", "TIME", [0xf0, 0xf0, 0xf5], ["c1"]],
        ["scores/NCAAF", "NCAAF", "CFB", [0xff, 0xd6, 0x00], ["ncaaf1"]],
        ["scores/NFL", "NFL", "NFL", [0xff, 0x46, 0x3c], ["nfl1", "nfl2"]],
        // A group it doesn't label: its own name, cut to fit, in the source's color.
        ["scores/XFL LEAGUE", "XFL LEAG", "XFL", [0xf0, 0xf0, 0xf5], ["xfl1"]],
        // Only what a side label may hold.
        ["scores/Série A", "SRIE A", "SRIE", [0xf0, 0xf0, 0xf5], ["ser1"]],
        // Items without a group play under the source's own label.
        ["scores", "SCORES", "SCOR", [0xf0, 0xf0, 0xf5], ["loose"]],
      ]);
      expect(got[1]?.stale).toBe(stale);
    });

    it("skips a league with no games: it has no channel at all", () => {
      const got = boardChannels([scores], store, new Set());
      expect(got.map((c) => c.key)).not.toContain("scores/NHL");
    });

    it("hands back the same arrays until the source's next update, so layouts are reused", () => {
      const first = boardChannels([scores], store, new Set());
      const again = boardChannels([scores], store, new Set());
      expect(again[1]?.items).toBe(first[1]?.items);
      const updated = { itemsOf: () => [item("nfl1", "scores", "NFL")] };
      const next = boardChannels([scores], updated, new Set());
      expect(next.map((c) => c.key)).toEqual(["scores/NFL"]);
      expect(next[0]?.items).not.toBe(first[1]?.items);
    });

    it("plays at most 32 groups from one source", () => {
      const many = {
        itemsOf: () => Array.from({ length: 40 }, (_, i) => item(`g${i}`, "scores", `G${i}`)),
      };
      expect(boardChannels([scores], many, new Set())).toHaveLength(32);
    });

    it("plays nothing for a grouped source with no items yet", () => {
      expect(boardChannels([scores], { itemsOf: () => [] }, new Set())).toEqual([]);
    });
  });
});
