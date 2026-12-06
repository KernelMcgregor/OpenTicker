import type { Rgb } from "./framebuffer";

/** The board's colors by role (docs/design.md, Color). Full RGB mode only (ADR 0017). */
export const COLORS = {
  /** Symbols, names when no team color, rank box. */
  text: [0xf0, 0xf0, 0xf5],
  /** Stock prices (cyan). */
  price: [0x00, 0xe6, 0xe6],
  /** Change ▲, a winning score in single-color fallbacks. */
  up: [0x28, 0xe6, 0x5a],
  /** Change ▼, the live dot. */
  down: [0xff, 0x3c, 0x32],
  /** Market cap, lines (`NY -1.5`), situation (yellow). */
  secondary: [0xff, 0xd6, 0x00],
  /** `vs`, totals, ages, a loser's final score, separators. */
  muted: [0x78, 0x78, 0x8a],
  /** The source tag block on a headline (`AP`, `NPR`), with black text. */
  sourceTag: [0xff, 0x96, 0x1e],
} as const satisfies Record<string, Rgb>;

/**
 * A headline's tag block and category by its subject (docs/design.md, News pages). Politics is
 * lavender, deliberately neither party color. TOP and unknown subjects use `COLORS.sourceTag`.
 */
export const CATEGORY_COLORS = {
  breaking: COLORS.down,
  us: COLORS.text,
  politics: [0xbe, 0x96, 0xff],
  world: [0x00, 0xc8, 0xc8],
  business: COLORS.up,
  tech: [0x50, 0xa0, 0xff],
  sports: COLORS.sourceTag,
} as const satisfies Record<string, Rgb>;

/** The dimmest a brand color's brightest channel may be on the board (docs/design.md). */
export const LED_SAFE_MIN = 200;

/**
 * `color` lifted so it reads on a black board: if its brightest channel is under
 * {@link LED_SAFE_MIN}, all three channels are scaled up until it isn't (navy, maroon, forest
 * green). Hue is kept; whole numbers out. Black stays black: it has no hue to lift.
 */
export function ledSafe([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b, 1);
  if (max >= LED_SAFE_MIN) return [r, g, b];
  // Multiply first: `n * (200 / max)` can land a hair under 200 for the brightest channel.
  const lift = (n: number) => Math.floor((n * LED_SAFE_MIN) / max);
  return [lift(r), lift(g), lift(b)];
}

/**
 * Parses a `#rrggbb` (or `rrggbb`) color from source data, or `undefined` for anything else.
 * Source data is untrusted: nothing but six hex digits is accepted.
 */
export function parseHex(text: string | undefined): Rgb | undefined {
  const match = /^#?([0-9a-f]{6})$/i.exec(text?.trim() ?? "");
  if (!match?.[1]) return undefined;
  const n = Number.parseInt(match[1], 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

const isBlack = ([r, g, b]: Rgb) => r === 0 && g === 0 && b === 0;

/**
 * A team's text color on the board: its primary color, LED-safe; the alternate color when the
 * primary is missing or black (black can't be lifted); white when neither works
 * (docs/design.md, "LED-safe team colors"). Colors are `#rrggbb` from source data.
 * Telling apart two teams whose colors end up too close is the two-color placeholder's job (#188).
 */
export function teamColor(color?: string, alternateColor?: string): Rgb {
  for (const hex of [color, alternateColor]) {
    const rgb = parseHex(hex);
    if (rgb && !isBlack(rgb)) return ledSafe(rgb);
  }
  return COLORS.text;
}

/** Squared RGB distance between two colors. */
export function distance2(a: Rgb, b: Rgb): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

/** WCAG relative luminance of an sRGB color, 0 (black) to 1 (white). */
function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colors, 1 (the same) to 21 (black on white). */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
