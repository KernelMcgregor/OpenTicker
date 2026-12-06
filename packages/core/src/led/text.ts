import type { BitmapFont } from "./bdf";
import type { Framebuffer, Rgb } from "./framebuffer";

/** How a font is drawn: the type ladder's variations on a bitmap font (docs/design.md, Type). */
export interface TextStyle {
  /**
   * Faux bold: each glyph drawn twice, 1 LED apart horizontally, with 1 LED of extra letter
   * spacing so letters don't merge.
   */
  readonly bold?: boolean;
  /** Rows doubled: tall and condensed, like a stadium scoreboard. Width is never doubled. */
  readonly tall?: boolean;
}

const PLAIN: TextStyle = {};

/**
 * Width of `text` in LEDs, without drawing it. Walks code points, so emoji count once. Bold adds
 * 1 LED between letters and 1 after the last (its second copy).
 */
export function measureText(text: string, font: BitmapFont, style: TextStyle = PLAIN): number {
  let width = 0;
  let count = 0;
  for (const char of text) {
    const glyph = font.glyph(char.codePointAt(0) ?? 0);
    if (!glyph) continue;
    width += glyph.advance;
    count++;
  }
  return style.bold ? width + count : width;
}

/**
 * Draws `text` on whole LEDs with the top of its line at (`x`, `y`), clipped to the board, and
 * returns its width in LEDs (the same as {@link measureText}). A tall line is twice the font's
 * height. Source text is untrusted: it is only ever looked up glyph by glyph, never interpreted.
 */
export function drawText(
  fb: Framebuffer,
  x: number,
  y: number,
  text: string,
  font: BitmapFont,
  color: Rgb,
  style: TextStyle = PLAIN,
): number {
  const bold = style.bold ? 1 : 0;
  const sy = style.tall ? 2 : 1;
  const left = Math.floor(x);
  const baseline = Math.floor(y) + font.ascent * sy;
  let pen = 0;
  for (const char of text) {
    const glyph = font.glyph(char.codePointAt(0) ?? 0);
    if (!glyph) continue;
    const gx = left + pen + glyph.xOffset;
    pen += glyph.advance + bold;
    // Skip glyphs wholly off the board: a long headline scrolling past is mostly off it.
    if (gx >= fb.cols || gx + glyph.width + bold <= 0) continue;
    const top = baseline - (glyph.yOffset + glyph.height) * sy;
    for (let row = 0; row < glyph.rows.length; row++) {
      const bits = glyph.rows[row] ?? 0;
      if (bits === 0) continue;
      for (let col = 0; col < glyph.width; col++) {
        if (((bits >>> (glyph.width - 1 - col)) & 1) === 0) continue;
        for (let dy = 0; dy < sy; dy++) {
          const ledY = top + row * sy + dy;
          fb.set(gx + col, ledY, color);
          if (bold) fb.set(gx + col + 1, ledY, color);
        }
      }
    }
  }
  return pen;
}
