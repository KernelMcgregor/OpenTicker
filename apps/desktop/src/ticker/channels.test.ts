import type { ChannelConfig, TickerItem } from "@openticker/core/types";
import { describe, expect, it } from "vitest";
import { boardChannels } from "./channels";

const item = (id: string, source: string): TickerItem => ({
  id,
  source,
  updatedAt: 1,
  kind: "text",
  text: id,
});

const items: Record<string, TickerItem[]> = {
  clocks: [item("c1", "clocks")],
  "rss-headlines": [item("h1", "rss-headlines")],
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
});
