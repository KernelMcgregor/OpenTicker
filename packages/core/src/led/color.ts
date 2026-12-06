// Color helpers for the logo pipeline and placeholders (#188). Internal: the LED-safe palette for
// everything else comes with the type ladder (#186), and these move onto it then.
import type { Rgb } from "./framebuffer";

/** The least the brightest channel of an LED-safe color may be (docs/design.md, "Color"). */
export const LED_SAFE_MIN = 200;

/**
 * `color` made bright enough for a black board: dark brand colors (navy, maroon, forest green)
 * are scaled, all three channels together, until the brightest is at least {@link LED_SAFE_MIN}.
 * Hue is kept; black stays black (it has no hue to keep).
 */
export function ledSafe(color: Rgb): Rgb {
  const [r, g, b] = color;
  const max = Math.max(r, g, b);
  if (max >= LED_SAFE_MIN || max <= 0) return [r, g, b];
  const k = LED_SAFE_MIN / max;
  return [
    Math.min(255, Math.round(r * k)),
    Math.min(255, Math.round(g * k)),
    Math.min(255, Math.round(b * k)),
  ];
}

/** A `#rrggbb` (or `rrggbb`) color, or `undefined` for anything else. Source data is untrusted. */
export function parseHex(hex: string | undefined): Rgb | undefined {
  const m = hex === undefined ? null : /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m?.[1]) return undefined;
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Squared RGB distance between two colors. */
export function distance2(a: Rgb, b: Rgb): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}
