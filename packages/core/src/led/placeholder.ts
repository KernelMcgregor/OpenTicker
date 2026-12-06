import type { BitmapFont } from "./bdf";
import type { Framebuffer, Rgb } from "./framebuffer";
import { contrastRatio, distance2, ledSafe, parseHex } from "./palette";
import { drawText, measureText } from "./text";

/**
 * The placeholders a card shows until its logo arrives, or when there is none (ADR 0018): designed,
 * never a broken-image icon. Drawn as in `docs/design-refs/board-mockup.html` (`badge`, `tile`)
 * and the reference cards (`matchup-final`, `stock`). They read item fields only, never a source.
 */

/** The fonts the placeholders use: 4x6 and 5x7 for a disc's letters, 6x10 and 9x15 for a tile's. */
export interface PlaceholderFonts {
  readonly "4x6": BitmapFont;
  readonly "5x7": BitmapFont;
  readonly "6x10": BitmapFont;
  readonly "9x15": BitmapFont;
}

/** A disc's letters and a ring that has no usable color of its own. */
const WHITE: Rgb = [240, 240, 245];
/** A tile with no brand color. */
const NEUTRAL: Rgb = [200, 200, 205];
const BLACK: Rgb = [0, 0, 0];

/** Colors closer than this (RGB distance) can't be told apart as a ring and its fill. */
const TOO_CLOSE = 64;

/** White letters below this contrast with their fill (WCAG's for large text) give way to black. */
const MIN_CONTRAST = 3;

/** Below this brightest channel a color is black for a placeholder's purposes. */
const BLACKISH = 40;

const blackish = (c: Rgb) => Math.max(c[0], c[1], c[2]) < BLACKISH;

/** What a team's disc needs: the fields of `Team`. */
export interface BadgeTeam {
  readonly abbreviation: string;
  /** `#rrggbb`. */
  readonly color?: string | undefined;
  readonly alternateColor?: string | undefined;
}

/**
 * A team's placeholder: a `size`-LED disc in its LED-safe color, a 2-LED ring in its alternate
 * color, and its abbreviation in white, or black where white wouldn't read on the fill (5x7 on discs of 20 LEDs and more with up to 3 letters, else
 * 4x6). A color that's missing, black, or too close to the other gives way to the other or white
 * (docs/design.md, "LED-safe team colors").
 */
export function drawBadge(
  fb: Framebuffer,
  x: number,
  y: number,
  size: number,
  team: BadgeTeam,
  fonts: PlaceholderFonts,
): void {
  const raw = parseHex(team.color);
  const rawAlt = parseHex(team.alternateColor);
  let fill = raw && !blackish(raw) ? ledSafe(raw) : undefined;
  let ring = rawAlt && !blackish(rawAlt) ? ledSafe(rawAlt) : undefined;
  if (!fill) [fill, ring] = [ring ?? NEUTRAL, undefined];
  if (!ring || distance2(ring, fill) < TOO_CLOSE ** 2) ring = WHITE;
  const r = size / 2;
  const c = r - 0.5;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const d = Math.hypot(i - c, j - c);
      if (d <= r - 0.2) fb.set(x + i, y + j, d > r - 2.4 ? ring : fill);
    }
  }
  const letters = [...team.abbreviation.toUpperCase()].filter((ch) => ch.trim() !== "");
  const font = size >= 20 && letters.length <= 3 ? fonts["5x7"] : fonts["4x6"];
  // Source text: only as many letters as fit inside the ring.
  let text = letters.join("");
  while (text.length > 0 && measureText(text, font) > size - 2)
    text = [...text].slice(0, -1).join("");
  const w = measureText(text, font);
  // White, as the mockup letters team colors, unless it's too close to the fill (#242).
  const ink =
    contrastRatio(WHITE, fill) < MIN_CONTRAST &&
    contrastRatio(BLACK, fill) > contrastRatio(WHITE, fill)
      ? BLACK
      : WHITE;
  drawText(
    fb,
    x + Math.round((size - w) / 2),
    y + Math.round((size - font.ascent) / 2),
    text,
    font,
    ink,
  );
}

/** What a quote's tile needs: its symbol, and a brand color if there is one. */
export interface TileQuote {
  readonly symbol: string;
  /** `#rrggbb`. */
  readonly color?: string | undefined;
}

/**
 * A stock's or coin's placeholder: a `size`-LED square with its corners cut, in its LED-safe
 * brand color (a neutral gray without one), and the symbol's first letter in bold black (9x15 on
 * tiles of 20 LEDs and more, else 6x10).
 */
export function drawTile(
  fb: Framebuffer,
  x: number,
  y: number,
  size: number,
  quote: TileQuote,
  fonts: PlaceholderFonts,
): void {
  const raw = parseHex(quote.color);
  const color = raw && !blackish(raw) ? ledSafe(raw) : NEUTRAL;
  const last = size - 1;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      if ((i === 0 || i === last) && (j === 0 || j === last)) continue;
      fb.set(x + i, y + j, color);
    }
  }
  const letter = [...quote.symbol.toUpperCase()].find((ch) => /[\p{L}\p{N}]/u.test(ch)) ?? "";
  const font = size >= 20 ? fonts["9x15"] : fonts["6x10"];
  // Faux bold: drawn twice, one LED apart, so it's one LED wider.
  const w = measureText(letter, font) + 1;
  const lx = x + Math.round((size - w) / 2);
  const ly = y + Math.round((size - font.ascent) / 2);
  drawText(fb, lx, ly, letter, font, BLACK);
  drawText(fb, lx + 1, ly, letter, font, BLACK);
}
