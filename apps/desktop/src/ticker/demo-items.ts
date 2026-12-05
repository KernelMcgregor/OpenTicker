import type { TickerItem } from "@openticker/core";

const base = { source: "demo", updatedAt: Date.now() };

/**
 * Hard-coded items until the data core sends real ones (Phase 3): one of each kind, so the strip
 * shows every layout (build plan Phase 2, "Done when").
 */
export const DEMO_ITEMS: readonly TickerItem[] = [
  {
    ...base,
    id: "demo:clock:ny",
    kind: "clock",
    label: "NEW YORK",
    tz: "America/New_York",
    hour12: false,
  },
  {
    ...base,
    id: "demo:clock:rome",
    kind: "clock",
    label: "ROME",
    tz: "Europe/Rome",
    hour12: false,
  },
  {
    ...base,
    id: "demo:clock:tokyo",
    kind: "clock",
    label: "TOKYO",
    tz: "Asia/Tokyo",
    hour12: false,
  },
  {
    ...base,
    id: "demo:game:1",
    kind: "game",
    league: "nfl",
    state: "in",
    home: { id: "19", abbreviation: "NYG", name: "Giants", score: 21 },
    away: { id: "6", abbreviation: "DAL", name: "Cowboys", score: 17 },
    startTime: "2026-12-06T18:00:00Z",
    period: "Q3",
    clock: "4:12",
  },
  {
    ...base,
    id: "demo:quote:aapl",
    kind: "quote",
    symbol: "AAPL",
    price: 231.5,
    change: 2.75,
    changePct: 1.2,
    marketState: "open",
  },
  {
    ...base,
    id: "demo:quote:spy",
    kind: "quote",
    symbol: "SPY",
    price: 598.12,
    change: -1.5,
    changePct: -0.25,
    marketState: "open",
  },
  {
    ...base,
    id: "demo:weather:rome",
    kind: "weather",
    place: "ROME",
    temp: 14,
    unit: "C",
    icon: "partly-cloudy",
  },
  {
    ...base,
    id: "demo:headline:1",
    kind: "headline",
    feed: "Open Ticker",
    title: "Your desktop LED board is scrolling",
  },
];
