// The `display` section of config.json, as the renderer takes it. Pure, so it's tested without a
// window. Style and mode values the renderer can't draw yet are reported, not guessed at.
import { LED_COLORS, type LedRows, type LedStyle } from "@openticker/core";
import type { DisplayConfig, LedConfig } from "@openticker/core/types";

/** The LED look from config: a named color is a single-color palette; `rgb` is full color. */
export function ledStyle(led: LedConfig): LedStyle {
  return {
    color: led.color === "rgb" ? "rgb" : LED_COLORS[led.color],
    dot: led.dot,
    gap: led.gap,
    glow: led.glow,
    unlit: led.unlit,
    brightness: led.brightness,
  };
}

/** The board height, if the renderer can draw it (8, 16, 32 or 64 rows; the core checks too). */
export function ledRows(rows: number): LedRows | undefined {
  return rows === 8 || rows === 16 || rows === 32 || rows === 64 ? rows : undefined;
}

/**
 * Which bundled font a board of `rows` uses (design.md, "Fonts"): 5x7 at 8 rows, leaving a row of
 * margin, as the renderer's golden images do; 9x15 otherwise.
 */
export function fontFor(rows: LedRows): "5x7" | "9x15" {
  return rows === 8 ? "5x7" : "9x15";
}

/** What the renderer can't do yet, to report instead of quietly drawing something else. */
export function unsupported(display: DisplayConfig): string[] {
  const notes: string[] = [];
  if (display.style !== "led") notes.push(`style "${display.style}" isn't drawn yet; using led`);
  if (display.mode !== "scroll") notes.push(`mode "${display.mode}" isn't built yet; scrolling`);
  return notes;
}
