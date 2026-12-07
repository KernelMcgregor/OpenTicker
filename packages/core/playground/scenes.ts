// Scenes for the renderer playground and the golden-image tests: the same items drawn in every
// style and size. Deterministic when given a fixed `now` and offset.
import font5x7 from "../../../assets/fonts/5x7.bdf?raw";
import font9x15 from "../../../assets/fonts/9x15.bdf?raw";
import { parseBdf } from "../src/led/bdf";
import { Compositor, DEFAULT_LED_STYLE, LED_COLORS, type LedStyle } from "../src/led/compositor";
import { Framebuffer, type LedRows } from "../src/led/framebuffer";
import { headlineCard } from "../src/render/cards";
import { paintStrip } from "../src/render/strip";
import { CleanTarget, LedTarget } from "../src/render/target";
import {
  BARE_PRE,
  type GameItem,
  MLB_LIVE,
  MLB_LOADED,
  NBA_FINAL,
  NFL_LIVE,
  NFL_RED_ZONE,
  NOTE_GAMES,
  SAMPLE_GAMES,
} from "../src/testing/games";
import {
  EDGE_QUOTES,
  MSFT_DOWN,
  type QuoteItem,
  SAMPLE_COINS,
  SAMPLE_STOCKS,
} from "../src/testing/quotes";
import {
  cardsSpecimen,
  compactSpecimen,
  gamesSpecimen,
  headlineSpecimen,
  LADDER,
  ladderSpecimen,
  newsSpecimen,
  paletteSpecimen,
  quotesSpecimen,
  SAMPLE_NOW,
  timesSpecimen,
} from "../src/testing/specimens";
import type { TickerItem } from "../src/types";

const base = { source: "playground", updatedAt: 0 };

/** One of each kind, as the demo strip in the ticker window shows. */
export const DEMO_ITEMS: readonly TickerItem[] = [
  { ...base, id: "c1", kind: "clock", label: "NEW YORK", tz: "America/New_York", hour12: false },
  { ...base, id: "c2", kind: "clock", label: "TOKYO", tz: "Asia/Tokyo", hour12: false },
  {
    ...base,
    id: "g1",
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
    id: "q1",
    kind: "quote",
    symbol: "AAPL",
    price: 231.5,
    change: 2.75,
    changePct: 1.2,
    marketState: "open",
  },
  {
    ...base,
    id: "q2",
    kind: "quote",
    symbol: "SPY",
    price: 598.12,
    change: -1.5,
    changePct: -0.25,
    marketState: "open",
  },
  { ...base, id: "w1", kind: "weather", place: "ROME", temp: 14, unit: "C", icon: "rain" },
  { ...base, id: "h1", kind: "headline", feed: "NPR", title: "Desktop LED boards are back" },
];

/** The renderer-change skill's edge cases: a 3-digit score and a long headline. */
export const EDGE_ITEMS: readonly TickerItem[] = [
  {
    ...base,
    id: "g2",
    kind: "game",
    league: "nba",
    state: "post",
    home: { id: "1", abbreviation: "BOS", name: "Celtics", score: 104 },
    away: { id: "2", abbreviation: "NYK", name: "Knicks", score: 99 },
    startTime: "2026-12-05T00:30:00Z",
    period: "F",
  },
  {
    ...base,
    id: "h2",
    kind: "headline",
    feed: "AP",
    title:
      "A very long headline that keeps going well past the edge of any strip the ticker could be",
  },
];

/** Clocks with seconds, in 24- and 12-hour form. */
export const SECONDS_ITEMS: readonly TickerItem[] = [
  {
    ...base,
    id: "s1",
    kind: "clock",
    label: "LONDON",
    tz: "Europe/London",
    hour12: false,
    seconds: true,
  },
  {
    ...base,
    id: "s2",
    kind: "clock",
    label: "NYC",
    tz: "America/New_York",
    hour12: true,
    seconds: true,
  },
];

/** A fixed time, so clock items draw the same in every golden. */
export const GOLDEN_NOW = new Date("2026-12-05T12:34:00Z");

export interface Scene {
  readonly name: string;
  readonly rows: LedRows;
  /** CSS size of the canvas. */
  readonly width: number;
  readonly height: number;
  readonly style: LedStyle | "clean";
  readonly items?: readonly TickerItem[];
  /** Items drawn stale (dimmed, with a mark): by id. */
  readonly stale?: readonly string[];
  /** Scroll offset in LEDs for the golden image, so each item kind shows up in one. */
  readonly offset?: number;
  /** A still type specimen (specimens.ts) drawn instead of items; LED styles only. */
  readonly specimen?: (fb: Framebuffer) => void;
}

/** The default look (ADR 0017): full RGB, flat square dots. */
const flat = DEFAULT_LED_STYLE;
/** The single-color look in settings, with round dots. */
const amber: LedStyle = { ...flat, color: LED_COLORS.amber, dot: "round" };

/** Every style at a strip size, plus the size edge cases (from #21's list). */
export const SCENES: readonly Scene[] = [
  // Every style, starting on the clocks: the default 32-row board, then the other heights.
  { name: "led-32", rows: 32, width: 960, height: 96, style: flat },
  { name: "led-64", rows: 64, width: 480, height: 192, style: flat },
  { name: "led-16", rows: 16, width: 480, height: 48, style: flat },
  { name: "led-16-96px", rows: 16, width: 960, height: 96, style: flat },
  { name: "led-8-24px", rows: 8, width: 480, height: 24, style: flat },
  // Round dots too small to be round fall back to squares.
  { name: "led-round-8-tiny-squares", rows: 8, width: 240, height: 12, style: amber },
  { name: "led-amber-16", rows: 16, width: 480, height: 48, style: amber },
  { name: "led-glow-16", rows: 16, width: 480, height: 48, style: { ...flat, glow: 0.6 } },
  { name: "led-fractional-pitch", rows: 16, width: 480, height: 50, style: flat },
  // Scrolled so each item kind and its colors appear in some golden.
  { name: "led-16-game", rows: 16, width: 480, height: 48, style: flat, offset: 310 },
  { name: "led-16-quotes", rows: 16, width: 960, height: 48, style: flat, offset: 560 },
  {
    name: "led-green-16-weather-headline",
    rows: 16,
    width: 960,
    height: 48,
    style: { ...flat, color: LED_COLORS.green },
    offset: 940,
  },
  // Clocks showing seconds, 24- and 12-hour.
  {
    name: "led-16-seconds",
    rows: 16,
    width: 960,
    height: 48,
    style: flat,
    items: SECONDS_ITEMS,
  },
  // Edge cases: a 3-digit score, and a long headline clipped at the right edge.
  {
    name: "led-edge-3-digit-score",
    rows: 16,
    width: 480,
    height: 48,
    style: flat,
    items: EDGE_ITEMS,
  },
  {
    name: "led-edge-long-headline",
    rows: 16,
    width: 480,
    height: 48,
    style: flat,
    items: EDGE_ITEMS,
    offset: 200,
  },
  // Stale items (design.md): the clocks fresh, the game and a quote stale, in both styles.
  {
    name: "led-16-stale",
    rows: 16,
    width: 960,
    height: 48,
    style: flat,
    stale: ["g1", "q1"],
    offset: 300,
  },
  {
    name: "clean-16-stale",
    rows: 16,
    width: 960,
    height: 48,
    style: "clean",
    stale: ["g1", "q1"],
    offset: 300,
  },
  // The clean style at a strip and at 24 px.
  { name: "clean-16", rows: 16, width: 480, height: 48, style: "clean" },
  { name: "clean-16-quotes", rows: 16, width: 960, height: 48, style: "clean", offset: 560 },
  { name: "clean-8-24px", rows: 8, width: 480, height: 24, style: "clean" },
  // The type ladder and palette (#186), as the card pictures in docs/design-refs/cards/ show them.
  {
    name: "type-ladder-64",
    rows: 64,
    width: 1152,
    height: 384,
    style: flat,
    specimen: ladderSpecimen,
  },
  {
    name: "type-cards-32",
    rows: 32,
    width: 1056,
    height: 128,
    style: flat,
    specimen: cardsSpecimen,
  },
  {
    name: "type-cards-32-amber",
    rows: 32,
    width: 1056,
    height: 128,
    style: amber,
    specimen: cardsSpecimen,
  },
  {
    name: "type-news-32",
    rows: 32,
    width: 1024,
    height: 128,
    style: flat,
    specimen: (fb) => newsSpecimen(fb, 0),
  },
  {
    name: "type-palette-32",
    rows: 32,
    width: 960,
    height: 128,
    style: flat,
    specimen: paletteSpecimen,
  },
  {
    name: "type-compact-16",
    rows: 16,
    width: 960,
    height: 64,
    style: flat,
    specimen: compactSpecimen,
  },
  // The cards (#58), as the TIMES and NEWS boards in docs/design-refs/board/ show them.
  {
    name: "card-times-32",
    rows: 32,
    width: 1024,
    height: 128,
    style: flat,
    specimen: (fb) => timesSpecimen(fb, 32),
  },
  {
    name: "card-times-16",
    rows: 16,
    width: 1152,
    height: 48,
    style: flat,
    specimen: (fb) => timesSpecimen(fb, 16),
  },
  {
    name: "card-news-32-breaking",
    rows: 32,
    width: 1024,
    height: 128,
    style: flat,
    specimen: (fb) => headlineSpecimen(fb, 32, -1),
  },
  {
    name: "card-news-32-title",
    rows: 32,
    width: 1024,
    height: 128,
    style: flat,
    specimen: (fb) => headlineSpecimen(fb, 32, 1),
  },
  {
    // Wide enough for the short headline in one line of Headline L (9x15B).
    name: "card-news-32-headline",
    rows: 32,
    width: 1152,
    height: 96,
    style: flat,
    specimen: (fb) => headlineSpecimen(fb, 32, 1),
  },
  {
    name: "card-news-16-breaking",
    rows: 16,
    width: 1024,
    height: 64,
    style: flat,
    specimen: (fb) => headlineSpecimen(fb, 16, -1),
  },
  {
    name: "card-news-16-title",
    rows: 16,
    width: 1024,
    height: 64,
    style: flat,
    specimen: (fb) => headlineSpecimen(fb, 16, 1),
  },
  // The game cards (#45), every state on both boards, as docs/design-refs/cards/matchup-*.png show
  // them, three to a scene so each fits the test browser's 1280 px viewport.
  ...[32, 16].flatMap((rows) =>
    [
      ["", SAMPLE_GAMES.slice(0, 3)],
      ["-2", SAMPLE_GAMES.slice(3)],
      // Edge cases: three-digit scores; an item with none of the optional fields (no colors).
      ["-edge", [NBA_FINAL, BARE_PRE]],
      // F/SO and F/10; a canceled and a postponed game (ADR 0030).
      ["-notes", NOTE_GAMES],
      // Baseball's bases and outs (#240).
      ["-baseball", [MLB_LIVE, MLB_LOADED]],
    ].map(
      ([suffix, games]): Scene => ({
        name: `card-games-${rows}${suffix}`,
        rows: rows as 16 | 32,
        width: 1248,
        height: rows * 3,
        style: flat,
        specimen: (fb) => gamesSpecimen(fb, rows as 16 | 32, games as readonly GameItem[]),
      }),
    ),
  ),
  // The red zone (#258): the same drive out of it and in it. 32 rows only: the one-line card has
  // no situation.
  {
    name: "card-games-32-red-zone",
    rows: 32,
    width: 1248,
    height: 96,
    style: flat,
    specimen: (fb) => gamesSpecimen(fb, 32, [NFL_LIVE, NFL_RED_ZONE]),
  },
  // The quote cards (#52) on both boards, as docs/design-refs/cards/stock.png and crypto.png show
  // them: up, down, coins, and the edge cases (no rank or cap, unchanged, a two-digit rank and a
  // six-figure price).
  ...[32, 16].flatMap((rows) =>
    [
      ["", [SAMPLE_STOCKS[0], MSFT_DOWN, SAMPLE_STOCKS[1]]],
      ["-crypto", SAMPLE_COINS.slice(0, 3)],
      ["-crypto-2", SAMPLE_COINS.slice(3)],
      ["-edge", EDGE_QUOTES],
    ].map(
      ([suffix, quotes]): Scene => ({
        name: `card-quotes-${rows}${suffix}`,
        rows: rows as 16 | 32,
        width: 1248,
        height: rows * 3,
        style: flat,
        specimen: (fb) => quotesSpecimen(fb, rows as 16 | 32, quotes as readonly QuoteItem[]),
      }),
    ),
  ),
  // Edge cases: a headline too long for any rung (ends in ...), a TOP story's default orange tag.
  {
    name: "card-news-32-edge-long",
    rows: 32,
    width: 640,
    height: 128,
    style: flat,
    specimen: longHeadline(32),
  },
  {
    name: "card-news-16-edge-long",
    rows: 16,
    width: 640,
    height: 64,
    style: flat,
    specimen: longHeadline(16),
  },
  // The headline ladder (#205): a short, a medium and a long headline on a 300-LED board.
  ...[32, 16].flatMap((rows) =>
    (["short", "medium", "long"] as const).map(
      (length): Scene => ({
        name: `card-news-${rows}-${length}`,
        rows: rows as 16 | 32,
        width: 1200,
        height: rows * 4,
        style: flat,
        specimen: (fb) => lengthHeadline(fb, rows as 16 | 32, length),
      }),
    ),
  ),
];

/** The headlines that show each end of the ladder (#205). */
const LADDER_HEADLINES = {
  short: "Fed holds rates steady",
  medium: "EU leaders agree on new energy package",
  long: "Senate passes stopgap funding bill, sending it to the House ahead of Friday's deadline",
} as const;

/** A WORLD story of each length, drawn the board's width. */
function lengthHeadline(fb: Framebuffer, rows: 16 | 32, length: keyof typeof LADDER_HEADLINES) {
  const item: TickerItem = {
    ...base,
    id: `ladder-${length}`,
    kind: "headline",
    feed: "BBC",
    category: "world",
    age: "35M",
    title: LADDER_HEADLINES[length],
  };
  headlineCard(item, { rows, ladder: LADDER, now: SAMPLE_NOW, width: fb.cols }).draw(fb, 0);
}

/** A TOP story far too long for the page, drawn the board's width. */
function longHeadline(rows: 16 | 32) {
  return (fb: Framebuffer) => {
    const title =
      "Officials say the long-delayed bridge repair will finally begin next spring, ".repeat(3);
    const item: TickerItem = {
      ...base,
      id: "long",
      kind: "headline",
      feed: "Reuters",
      category: "top",
      age: "12M",
      title,
    };
    headlineCard(item, { rows, ladder: LADDER, now: SAMPLE_NOW, width: fb.cols }).draw(fb, 0);
  };
}

const big = parseBdf(font9x15);
const fonts = { 8: parseBdf(font5x7), 16: big, 32: big, 64: big } as const;

/** A drawing of `scene` that can be redrawn at any scroll offset. */
export function sceneRenderer(canvas: HTMLCanvasElement, scene: Scene) {
  const dpr = window.devicePixelRatio || 1;
  canvas.style.width = `${scene.width}px`;
  canvas.style.height = `${scene.height}px`;
  canvas.width = Math.round(scene.width * dpr);
  canvas.height = Math.round(scene.height * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2D canvas");
  const font = fonts[scene.rows];
  const items = scene.items ?? DEMO_ITEMS;
  const fb = Framebuffer.forWindow(scene.width, scene.height, scene.rows);
  const compositor = new Compositor((w, h) => {
    const layer = new OffscreenCanvas(w, h);
    const layerCtx = layer.getContext("2d");
    if (!layerCtx) throw new Error("no 2D offscreen canvas");
    return { image: layer, ctx: layerCtx };
  });
  const style = scene.style;
  const specimen = scene.specimen;
  if (specimen && style !== "clean") {
    specimen(fb);
    return (): number => {
      compositor.draw(ctx, fb, style, canvas.width, canvas.height);
      return fb.cols;
    };
  }
  const target =
    scene.style === "clean"
      ? new CleanTarget(ctx, fb.cols, fb.rows, canvas.width, canvas.height, font)
      : new LedTarget(fb, font);
  const stale = new Set(items.filter((item) => scene.stale?.includes(item.id)));
  const width = paintStrip(target, items, fb.cols, GOLDEN_NOW, stale);

  /** Draws the strip moved `offset` LEDs left. Returns the content width. */
  return (offset: number, now: Date = GOLDEN_NOW): number => {
    target.clear();
    paintStrip(target, items, 1 - offset, now, stale);
    if (scene.style !== "clean") compositor.draw(ctx, fb, scene.style, canvas.width, canvas.height);
    return width;
  };
}
