// Type specimens for the playground and the golden-image tests: the type ladder and palette
// (docs/design.md, Type and Color) drawn as the card pictures in docs/design-refs/cards/ show them,
// at the mockup's positions and with its sample text. The unit tests compare these with the pixel
// references, LED for LED. Clocks, headlines (#58) and games (#45) are the real cards
// (render/cards.ts); stock text stays a specimen until its card (#52).
import font4x6 from "../../../../assets/fonts/4x6.bdf?raw";
import font5x7 from "../../../../assets/fonts/5x7.bdf?raw";
import font6x10 from "../../../../assets/fonts/6x10.bdf?raw";
import font7x13B from "../../../../assets/fonts/7x13B.bdf?raw";
import font9x15 from "../../../../assets/fonts/9x15.bdf?raw";
import font9x15B from "../../../../assets/fonts/9x15B.bdf?raw";
import font10x20 from "../../../../assets/fonts/10x20.bdf?raw";
import { parseBdf } from "../led/bdf";
import type { Framebuffer, Rgb } from "../led/framebuffer";
import { COLORS, ledSafe } from "../led/palette";
import { ARROWS, drawSprite } from "../led/sprites";
import { drawText } from "../led/text";
import { drawPrice, drawType, type TypeLadder, typeLadder } from "../led/type";
import {
  type CardRows,
  clockCard,
  gameCard,
  headlineCard,
  type NewsPage,
  newsPageCard,
} from "../render/cards";
import type { TickerItem } from "../types";
import { type GameItem, NFL_LIVE, SAMPLE_TIME_ZONE } from "./games";

export const LADDER: TypeLadder = typeLadder({
  "4x6": parseBdf(font4x6),
  "5x7": parseBdf(font5x7),
  "6x10": parseBdf(font6x10),
  "9x15": parseBdf(font9x15),
  "10x20": parseBdf(font10x20),
  "9x15B": parseBdf(font9x15B),
  "7x13B": parseBdf(font7x13B),
});

const { text: WHITE, muted: DIM, secondary: YELLOW, up: GREEN, down: RED, price: CYAN } = COLORS;
const BLACK: Rgb = [0, 0, 0];

function outline(fb: Framebuffer, x: number, y: number, w: number, h: number, color: Rgb): void {
  fb.fillRect(x, y, w, 1, color);
  fb.fillRect(x, y + h - 1, w, 1, color);
  fb.fillRect(x, y, 1, h, color);
  fb.fillRect(x + w - 1, y, 1, h, color);
}

/** The mockup's sample time: Sunday 6:04A in New York, 8:04P in Tokyo. */
export const SAMPLE_NOW = new Date("2026-12-06T11:04:00Z");

const sample = { source: "sample", updatedAt: 0 } as const;

/** The mockup's world clocks (`CLOCKS` in board-mockup.html). */
export const SAMPLE_CLOCKS = (
  [
    ["NEW YORK", "America/New_York"],
    ["LONDON", "Europe/London"],
    ["ROME", "Europe/Rome"],
    ["TOKYO", "Asia/Tokyo"],
  ] as const
).map(
  ([label, tz]): Extract<TickerItem, { kind: "clock" }> => ({
    ...sample,
    id: `clock:${tz}`,
    kind: "clock",
    label,
    tz,
    hour12: true,
  }),
);

/** The mockup's headlines (`NEWS` in board-mockup.html), but the breaking one (#197). */
export const SAMPLE_HEADLINES = (
  [
    [
      "NPR",
      "politics",
      "18M",
      "Senate passes stopgap funding bill, sending it to the House ahead of Friday's deadline",
    ],
    ["BBC", "world", "35M", "EU leaders agree on new energy package"],
    [
      "RTRS",
      "business",
      "1H",
      "Fed holds rates steady and signals two cuts are still likely next year as inflation cools",
    ],
    ["HN", "tech", "2H", "Show HN: an open-source LED ticker for your desktop"],
    ["ESPN", "sports", "3H", "Georgia clinches SEC East with 31-7 win over Florida"],
  ] as const
).map(
  ([feed, category, age, title]): Extract<TickerItem, { kind: "headline" }> => ({
    ...sample,
    id: `news:${feed}`,
    kind: "headline",
    feed,
    category,
    age,
    title,
  }),
);

/** The mockup's breaking story: the item model has no breaking flag yet (#197). */
export const BREAKING_PAGE: NewsPage = {
  tag: "AP",
  category: "BREAKING",
  color: COLORS.down,
  age: "2M",
  title:
    "MAGNITUDE 6.1 EARTHQUAKE STRIKES OFF THE COAST OF CENTRAL CHILE; NO TSUNAMI WARNING ISSUED",
};

/** World clock, 32 x 32 (`world-clock.png`): Tokyo's clock card. */
export function clockSpecimen(fb: Framebuffer, x: number): number {
  const card = clockCard(SAMPLE_CLOCKS[3] as (typeof SAMPLE_CLOCKS)[number], {
    rows: 32,
    ladder: LADDER,
    now: SAMPLE_NOW,
    width: fb.cols,
  });
  card.draw(fb, x);
  return card.width;
}

/**
 * Stock, 115 x 32 (`stock.png`): rank and `$SYMBOL` in Title, cap and change in Body, the change
 * arrow sprite, the price. The logo box (24 x 24 at x + 17, row 4) is left empty (#188).
 */
export function stockSpecimen(fb: Framebuffer, x: number): number {
  outline(fb, x + 1, 9, 12, 15, WHITE);
  drawType(fb, x + 4, 12, "1", LADDER.title, WHITE);
  const p = x + 45;
  const symbol = drawType(fb, p, 1, "$AAPL", LADDER.title, WHITE);
  drawType(fb, p + symbol + 4, 3, "$3.61T", LADDER.body, YELLOW);
  drawSprite(fb, p, 12, ARROWS.up);
  drawType(fb, p + 7, 10, "1.73%", LADDER.body, GREEN);
  drawPrice(fb, p, 17, "$232.63", LADDER, CYAN);
  return 115;
}

/** Live football matchup, 95 x 32 (`matchup-live-football.png`), with placeholder discs. */
export function matchupSpecimen(fb: Framebuffer, x: number): number {
  const card = gameCard(NFL_LIVE, {
    rows: 32,
    ladder: LADDER,
    now: SAMPLE_NOW,
    width: fb.cols,
    timeZone: SAMPLE_TIME_ZONE,
  });
  card.draw(fb, x);
  return card.width;
}

/** News page, 256 x 32 (`news-page-32-1.png`): the breaking story, 3 lines of bold Body. */
export function newsSpecimen(fb: Framebuffer, x: number): number {
  newsPageCard(BREAKING_PAGE, 256, 32, LADDER).draw(fb, x);
  return 256;
}

/** LEDs between cards (docs/design.md, Separators). */
const GAP = 7;

/** The TIMES channel's cards in a row, as `board-cards-<rows>-times.png` shows them. */
export function timesSpecimen(fb: Framebuffer, rows: CardRows): void {
  let x = 0;
  for (const item of SAMPLE_CLOCKS) {
    const card = clockCard(item, { rows, ladder: LADDER, now: SAMPLE_NOW, width: fb.cols });
    card.draw(fb, x);
    x += card.width + GAP;
  }
}

/** Headline `i` of the sample (or the breaking story, -1) as a page the board's width. */
export function headlineSpecimen(fb: Framebuffer, rows: CardRows, i: number): void {
  const item = SAMPLE_HEADLINES[i];
  if (!item) {
    newsPageCard(BREAKING_PAGE, fb.cols, rows, LADDER).draw(fb, 0);
    return;
  }
  headlineCard(item, { rows, ladder: LADDER, now: SAMPLE_NOW, width: fb.cols }).draw(fb, 0);
}

/** `games` as cards in a row, as a sports channel lays them out. */
export function gamesSpecimen(fb: Framebuffer, rows: CardRows, games: readonly GameItem[]): void {
  let x = 0;
  for (const item of games) {
    const card = gameCard(item, {
      rows,
      ladder: LADDER,
      now: SAMPLE_NOW,
      width: fb.cols,
      timeZone: SAMPLE_TIME_ZONE,
    });
    card.draw(fb, x);
    x += card.width + GAP;
  }
}

/** The clock, stock and matchup specimens in a row on the 32-row board. */
export function cardsSpecimen(fb: Framebuffer): void {
  let x = 0;
  for (const card of [clockSpecimen, stockSpecimen, matchupSpecimen]) x += card(fb, x) + GAP;
}

/** Every rung of the ladder, largest first, on the 64-row board. */
export function ladderSpecimen(fb: Framebuffer): void {
  drawType(fb, 1, 1, "HEADLINE 9X15 QUAKE", LADDER.headline, WHITE);
  drawType(fb, 1, 18, "TITLE $AAPL 2ND & 5", LADDER.title, WHITE);
  drawType(fb, 1, 30, "BODY 1.73% Q3 4:12 $3.61T", LADDER.body, WHITE);
  drawType(fb, 1, 39, "SMALL 11-0 12M VS H45 L32", LADDER.small, WHITE);
  const big = drawType(fb, 1, 48, "8:04P 27", LADDER.big, WHITE);
  drawPrice(fb, big + 6, 48, "$232.63", LADDER, CYAN);
}

/** The compact 16-row board's sizes: a one-line matchup in Title, then Body and Small. */
export function compactSpecimen(fb: Framebuffer): void {
  let x = 1;
  x += drawType(fb, x, 3, "BUF 27 - 24 NYJ", LADDER.title, WHITE) + 6;
  x += drawType(fb, x, 4, "Q3 4:12", LADDER.body, YELLOW) + 6;
  x += drawType(fb, x, 5, "11-0", LADDER.small, DIM) + 6;
  drawSprite(fb, x, 6, ARROWS.down);
  drawType(fb, x + 7, 4, "0.25%", LADDER.body, RED);
}

/** Dark brand colors before and after `ledSafe`: navy, maroon, forest green, purple. */
const BRANDS: readonly Rgb[] = [
  [0x0b, 0x16, 0x2a],
  [0x5a, 0x14, 0x14],
  [0x20, 0x3c, 0x20],
  [0x24, 0x10, 0x48],
];

/** Every palette color in Title and Body, the arrows, the source tag, and `ledSafe` at work. */
export function paletteSpecimen(fb: Framebuffer): void {
  let x = 1;
  for (const [word, color] of [
    ["TEXT", WHITE],
    ["PRICE", CYAN],
    ["UP", GREEN],
    ["DOWN", RED],
    ["CAP", YELLOW],
    ["MUTED", DIM],
  ] as const) {
    const w = drawType(fb, x, 1, word, LADDER.title, color);
    drawType(fb, x, 12, word, LADDER.body, color);
    x += w + 5;
  }
  drawSprite(fb, x, 3, ARROWS.up);
  drawSprite(fb, x, 14, ARROWS.down);
  x += 10;
  fb.fillRect(x, 1, 18, 11, COLORS.sourceTag);
  drawText(fb, x + 3, 3, "AP", LADDER.body.font, BLACK, { bold: true });
  x = 1;
  for (const brand of BRANDS) {
    x += drawType(fb, x, 22, "TEAM", LADDER.body, brand) + 2;
    x += drawType(fb, x, 22, "TEAM", LADDER.body, ledSafe(brand)) + 6;
  }
}
