import type { BitmapFont } from "./bdf";
import type { Framebuffer, Rgb } from "./framebuffer";
import { drawText, measureText, type TextStyle } from "./text";

/** The bundled fonts the type ladder is built from (X11 misc-fixed, `assets/fonts`; #120, #205). */
export type LadderFont = "4x6" | "5x7" | "6x10" | "9x15" | "10x20" | "9x15B" | "7x13B";

/** A size on the board, by what it's used for (docs/design.md, Type). */
export type TypeRole =
  | "big"
  | "title"
  | "body"
  | "small"
  | "headline"
  | "headlineXl"
  | "headlineL"
  | "headlineM";

/** One rung of the ladder: a font and how it's drawn. */
export interface TypeSpec {
  readonly font: LadderFont;
  readonly style: TextStyle;
}

/**
 * The type ladder (docs/design.md, Type). Every size is a bundled font as is, bolded, or doubled
 * in height; nothing is ever doubled in width.
 */
export const TYPE_LADDER = {
  /** 14 rows: prices, scores, temperatures, times, winner banners. */
  big: { font: "5x7", style: { bold: true, tall: true } },
  /** 10 rows: symbols, team names, situation (`2ND & 5`). */
  title: { font: "6x10", style: { bold: true } },
  /** 7 rows: change %, market cap, date, time, line, period and clock. */
  body: { font: "5x7", style: {} },
  /** 6 rows: records, ages, high / low, `vs`. */
  small: { font: "4x6", style: {} },
  /** 15 rows: placeholder tiles' letters; headlines that no bold rung can set (#205). */
  headline: { font: "9x15", style: {} },
  /** 20 rows (capitals 13), bold: a short headline in one line on the standard board. */
  headlineXl: { font: "10x20", style: {} },
  /** 15 rows (capitals 10), bold: one or two lines of headline. */
  headlineL: { font: "9x15B", style: {} },
  /** 13 rows (capitals 9), bold: one or two lines of a longer headline. */
  headlineM: { font: "7x13B", style: {} },
} as const satisfies Record<TypeRole, TypeSpec>;

/** A rung of the ladder with its font parsed: what drawing needs. */
export interface Type {
  readonly font: BitmapFont;
  readonly style: TextStyle;
  /** Height of a line in LEDs. */
  readonly rows: number;
}

/** The ladder with its fonts parsed. Build once with {@link typeLadder}. */
export type TypeLadder = Readonly<Record<TypeRole, Type>>;

/** Binds the ladder to parsed fonts (the caller loads `assets/fonts/<name>.bdf`). */
export function typeLadder(fonts: Readonly<Record<LadderFont, BitmapFont>>): TypeLadder {
  const bind = ({ font, style }: TypeSpec): Type => {
    const parsed = fonts[font];
    return { font: parsed, style, rows: parsed.height * (style.tall ? 2 : 1) };
  };
  return {
    big: bind(TYPE_LADDER.big),
    title: bind(TYPE_LADDER.title),
    body: bind(TYPE_LADDER.body),
    small: bind(TYPE_LADDER.small),
    headline: bind(TYPE_LADDER.headline),
    headlineXl: bind(TYPE_LADDER.headlineXl),
    headlineL: bind(TYPE_LADDER.headlineL),
    headlineM: bind(TYPE_LADDER.headlineM),
  };
}

/** Width of `text` in `type`, in LEDs. */
export function measureType(text: string, type: Type): number {
  return measureText(text, type.font, type.style);
}

/** Draws `text` in `type` with its line's top at (`x`, `y`); returns its width in LEDs. */
export function drawType(
  fb: Framebuffer,
  x: number,
  y: number,
  text: string,
  type: Type,
  color: Rgb,
): number {
  return drawText(fb, x, y, text, type.font, color, type.style);
}

/**
 * Width of a price set by {@link drawPrice}: a leading `$` in Body, 1 LED, then the rest in Big.
 */
export function measurePrice(text: string, ladder: TypeLadder): number {
  if (!text.startsWith("$")) return measureType(text, ladder.big);
  return measureType("$", ladder.body) + 1 + measureType(text.slice(1), ladder.big);
}

/**
 * Draws a price the way price boards set it: a leading `$` small (Body, 1 row down, so its top
 * lines up with the digits'), then the digits in Big. The `$` is never scaled; doubled, it turns
 * into a smudge (docs/design.md, Stock). Returns the width in LEDs.
 */
export function drawPrice(
  fb: Framebuffer,
  x: number,
  y: number,
  text: string,
  ladder: TypeLadder,
  color: Rgb,
): number {
  if (!text.startsWith("$")) return drawType(fb, x, y, text, ladder.big, color);
  const dollar = drawType(fb, x, y + 1, "$", ladder.body, color);
  return dollar + 1 + drawType(fb, x + dollar + 1, y, text.slice(1), ladder.big, color);
}
