import { describe, expect, it } from "vitest";
import { PLUGIN_API_VERSION, type TickerItem } from "./index";

const base = { id: "test:1", source: "test", updatedAt: 1_765_000_000_000 };

/** One item of every kind, typed against the generated contract (the same shapes the Rust tests use). */
const samples: TickerItem[] = [
  {
    ...base,
    group: "NFL",
    kind: "game",
    league: "nfl",
    state: "in",
    home: { id: "19", abbreviation: "NYG", name: "Giants", score: 21 },
    away: { id: "6", abbreviation: "DAL", name: "Cowboys", score: 17 },
    startTime: "2026-12-06T18:00:00Z",
    detail: "2nd & 5 at DAL 14",
    possession: "home",
    winProb: { home: 0.62, away: 0.38, source: "kalshi" },
  },
  {
    ...base,
    kind: "quote",
    symbol: "AAPL",
    price: 231.5,
    change: -1.25,
    changePct: -0.54,
    marketState: "open",
  },
  { ...base, kind: "headline", feed: "NPR", title: "Headline", age: "2h" },
  { ...base, kind: "weather", place: "Rome", temp: 14, unit: "C", icon: "sun", hi: 17 },
  { ...base, kind: "clock", label: "TOKYO", tz: "Asia/Tokyo", hour12: false },
  { ...base, kind: "text", text: "Opening Day in 12 days" },
];

/** What the renderer does: dispatch on `kind` only (ADR 0004). */
function label(item: TickerItem): string {
  switch (item.kind) {
    case "game":
      return `${item.away.abbreviation} ${item.away.score ?? ""} ${item.home.abbreviation} ${item.home.score ?? ""}`;
    case "quote":
      return item.symbol;
    case "headline":
      return item.title;
    case "weather":
      return `${item.place} ${item.temp}°${item.unit}`;
    case "clock":
      return item.label;
    case "text":
      return item.text;
  }
}

describe("generated item contract", () => {
  it("covers every kind and narrows on it", () => {
    expect(samples.map((item) => item.kind)).toEqual([
      "game",
      "quote",
      "headline",
      "weather",
      "clock",
      "text",
    ]);
    expect(samples.map(label)).toEqual([
      "DAL 17 NYG 21",
      "AAPL",
      "Headline",
      "Rome 14°C",
      "TOKYO",
      "Opening Day in 12 days",
    ]);
  });

  it("exposes the plugin API version from the Rust model", () => {
    expect(PLUGIN_API_VERSION).toBe(1);
  });
});
