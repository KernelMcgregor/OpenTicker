// Type specimens for the playground and the golden-image tests: the type ladder and palette
// (docs/design.md, Type and Color) drawn as the card pictures in docs/design-refs/cards/ show them,
// at the mockup's positions and with its sample text. Not the cards themselves (those are #58): the
// unit tests compare these with the pixel references, LED for LED.
import font4x6 from "../../../../assets/fonts/4x6.bdf?raw";
import font5x7 from "../../../../assets/fonts/5x7.bdf?raw";
import font6x10 from "../../../../assets/fonts/6x10.bdf?raw";
import font9x15 from "../../../../assets/fonts/9x15.bdf?raw";
import { parseBdf } from "../led/bdf";
import type { Framebuffer, Rgb } from "../led/framebuffer";
import { COLORS, ledSafe } from "../led/palette";
import { ARROWS, drawSprite } from "../led/sprites";
import { drawText } from "../led/text";
import { drawPrice, drawType, type TypeLadder, typeLadder } from "../led/type";

export const LADDER: TypeLadder = typeLadder({
  "4x6": parseBdf(font4x6),
  "5x7": parseBdf(font5x7),
  "6x10": parseBdf(font6x10),
  "9x15": parseBdf(font9x15),
});

const { text: WHITE, muted: DIM, secondary: YELLOW, up: GREEN, down: RED, price: CYAN } = COLORS;
/** The matchup frame (docs/design.md, Game). */
const FRAME: Rgb = [0x2c, 0x2c, 0x36];
const BLACK: Rgb = [0, 0, 0];

function outline(fb: Framebuffer, x: number, y: number, w: number, h: number, color: Rgb): void {
  fb.fillRect(x, y, w, 1, color);
  fb.fillRect(x, y + h - 1, w, 1, color);
  fb.fillRect(x, y, 1, h, color);
  fb.fillRect(x + w - 1, y, 1, h, color);
}

/** World clock, 32 x 32 (`world-clock.png`): city in Body, time in Big, day in Small. */
export function clockSpecimen(fb: Framebuffer, x: number): number {
  drawType(fb, x + 1, 1, "TOKYO", LADDER.body, DIM);
  drawType(fb, x + 1, 10, "8:04P", LADDER.big, WHITE);
  drawType(fb, x + 1, 26, "SUN", LADDER.small, DIM);
  return 32;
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

/**
 * Live football matchup, 95 x 32 (`matchup-live-football.png`): scores in Big, period and clock in
 * Body, situation in Title, detail in Small. The logo boxes (14 x 14 at x + 3) are left empty.
 */
export function matchupSpecimen(fb: Framebuffer, x: number): number {
  outline(fb, x, 0, 95, 32, FRAME);
  drawType(fb, x + 21, 1, "17", LADDER.big, WHITE);
  drawType(fb, x + 21, 17, "20", LADDER.big, WHITE);
  // The mockup's ball, after the score of the team with the ball.
  for (const [bx, by] of [
    [1, 0],
    [2, 0],
    [0, 1],
    [1, 1],
    [2, 1],
    [3, 1],
    [1, 2],
    [2, 2],
  ] as const) {
    fb.set(x + 35 + bx, 22 + by, COLORS.sourceTag);
  }
  fb.fillRect(x + 42, 3, 3, 3, RED);
  drawType(fb, x + 47, 1, "Q3 4:12", LADDER.body, WHITE);
  drawType(fb, x + 42, 11, "2ND & 5", LADDER.title, YELLOW);
  drawType(fb, x + 42, 24, "AT KC 34", LADDER.small, DIM);
  return 95;
}

/**
 * News page, 256 x 32 (`news-page-32-1.png`): source tag in bold Body black on the category color,
 * category and age in Small, the headline in 3 lines of Body.
 */
export function newsSpecimen(fb: Framebuffer, x: number): number {
  fb.fillRect(x, 2, 33, 11, RED);
  drawText(fb, x + 11, 4, "AP", LADDER.body.font, BLACK, { bold: true });
  drawType(fb, x, 17, "BREAKING", LADDER.small, RED);
  drawType(fb, x, 25, "2M", LADDER.small, DIM);
  drawType(fb, x + 38, 2, "MAGNITUDE 6.1 EARTHQUAKE STRIKES OFF THE", LADDER.body, WHITE);
  drawType(fb, x + 38, 12, "COAST OF CENTRAL CHILE; NO TSUNAMI WARNING", LADDER.body, WHITE);
  drawType(fb, x + 38, 22, "ISSUED", LADDER.body, WHITE);
  return 256;
}

/** LEDs between cards (docs/design.md, Separators). */
const GAP = 7;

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
