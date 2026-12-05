import type { BitmapFont } from "./bdf";
import type { Framebuffer, Rgb } from "./framebuffer";

/** Width of `text` in LEDs, without drawing it. Walks code points, so emoji count once. */
export function measureText(text: string, font: BitmapFont): number {
  let width = 0;
  for (const char of text) width += font.glyph(char.codePointAt(0) ?? 0)?.advance ?? 0;
  return width;
}

/**
 * Draws `text` on whole LEDs with the top of its line at (`x`, `y`), clipped to the board, and
 * returns its width in LEDs (the same as {@link measureText}). Source text is untrusted: it is
 * only ever looked up glyph by glyph, never interpreted.
 */
export function drawText(
  fb: Framebuffer,
  x: number,
  y: number,
  text: string,
  font: BitmapFont,
  color: Rgb,
): number {
  const left = Math.floor(x);
  const baseline = Math.floor(y) + font.ascent;
  let pen = 0;
  for (const char of text) {
    const glyph = font.glyph(char.codePointAt(0) ?? 0);
    if (!glyph) continue;
    const gx = left + pen + glyph.xOffset;
    pen += glyph.advance;
    // Skip glyphs wholly off the board: a long headline scrolling past is mostly off it.
    if (gx >= fb.cols || gx + glyph.width <= 0) continue;
    const top = baseline - (glyph.yOffset + glyph.height);
    for (let row = 0; row < glyph.rows.length; row++) {
      const bits = glyph.rows[row] ?? 0;
      if (bits === 0) continue;
      for (let col = 0; col < glyph.width; col++) {
        if ((bits >>> (glyph.width - 1 - col)) & 1) fb.set(gx + col, top + row, color);
      }
    }
  }
  return pen;
}
