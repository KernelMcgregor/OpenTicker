import type { TickerItem } from "@openticker/core";
import type { ChannelConfig } from "@openticker/core/types";

const base = { source: "demo", updatedAt: Date.now() };
const clocks = { ...base, source: "demo-clocks" };
const news = { ...base, source: "demo-news" };

/**
 * Items for the page in a plain browser (screenshots), where no core sends real ones: one of each
 * kind, so the strip shows every layout, and clocks and headlines for the board's channels.
 */
export const DEMO_ITEMS: readonly TickerItem[] = [
  {
    ...clocks,
    id: "demo:clock:ny",
    kind: "clock",
    label: "NEW YORK",
    tz: "America/New_York",
    hour12: false,
  },
  {
    ...clocks,
    id: "demo:clock:rome",
    kind: "clock",
    label: "ROME",
    tz: "Europe/Rome",
    hour12: false,
  },
  {
    ...clocks,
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
    ...news,
    id: "demo:headline:1",
    kind: "headline",
    feed: "OT",
    category: "tech",
    age: "2M",
    title: "Your desktop LED board is scrolling",
  },
  {
    ...news,
    id: "demo:headline:2",
    kind: "headline",
    feed: "OT",
    category: "world",
    age: "5M",
    title: "Every module plays as a channel, with its name down the side",
  },
];

/** The demo's channels, as the core would send them for clocks and headlines. */
export const DEMO_CHANNELS: readonly ChannelConfig[] = [
  { source: "demo-clocks", label: "TIMES", short: "TIME", color: "#BE96FF" },
  { source: "demo-news", label: "NEWS", short: "NEWS", color: "#F0F0F5" },
];
