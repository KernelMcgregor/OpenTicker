import { describe, expect, it } from "vitest";
import font4x6 from "../../../../assets/fonts/4x6.bdf?raw";
import font5x7 from "../../../../assets/fonts/5x7.bdf?raw";
import font5x8 from "../../../../assets/fonts/5x8.bdf?raw";
import font6x10 from "../../../../assets/fonts/6x10.bdf?raw";
import font9x15 from "../../../../assets/fonts/9x15.bdf?raw";
import { parseBdf } from "./bdf";

/** A two-glyph font: "A" and the default char (code 0, a box). */
const TINY = `STARTFONT 2.1
FONT tiny
SIZE 3 75 75
FONTBOUNDINGBOX 3 4 0 -1
STARTPROPERTIES 3
FONT_ASCENT 3
FONT_DESCENT 1
DEFAULT_CHAR 0
ENDPROPERTIES
CHARS 2
STARTCHAR box
ENCODING 0
SWIDTH 500 0
DWIDTH 4 0
BBX 3 3 0 0
BITMAP
E0
A0
E0
ENDCHAR
STARTCHAR A
ENCODING 65
SWIDTH 500 0
DWIDTH 4 0
BBX 3 4 0 -1
BITMAP
40
A0
E0
A0
ENDCHAR
ENDFONT
`;

describe("parseBdf", () => {
  it("reads metrics and glyph bitmaps", () => {
    const font = parseBdf(TINY);
    expect(font.name).toBe("tiny");
    expect([font.ascent, font.descent, font.height]).toEqual([3, 1, 4]);
    const a = font.glyphs.get(65);
    expect(a).toMatchObject({ advance: 4, width: 3, height: 4, xOffset: 0, yOffset: -1 });
    // Rows as bitmasks, most significant bit = leftmost pixel of a 3-wide glyph.
    expect(a?.rows).toEqual([0b010, 0b101, 0b111, 0b101]);
  });

  it("falls back to DEFAULT_CHAR, then '?', for missing characters", () => {
    const font = parseBdf(TINY);
    expect(font.glyph("Z".codePointAt(0) ?? 0)).toBe(font.glyphs.get(0));
  });

  it("rejects text that isn't a BDF font", () => {
    expect(() => parseBdf("hello")).toThrow(/not a BDF font/);
  });

  it.each([
    ["4x6", font4x6, 5, 1, 4],
    ["5x7", font5x7, 6, 1, 5],
    ["5x8", font5x8, 7, 1, 5],
    ["6x10", font6x10, 8, 2, 6],
    ["9x15", font9x15, 12, 3, 9],
  ])("parses the bundled %s font", (_, text, ascent, descent, advance) => {
    const font = parseBdf(text);
    expect([font.ascent, font.descent]).toEqual([ascent, descent]);
    // Every printable ASCII character and the degree sign.
    for (let code = 0x20; code < 0x7f; code++) {
      expect(font.glyphs.get(code)?.advance, `U+${code.toString(16)}`).toBe(advance);
    }
    expect(font.glyphs.has(0xb0)).toBe(true); // °
  });

  it("has the up / down arrows for prices in every font but 4x6", () => {
    for (const text of [font5x7, font5x8, font6x10, font9x15]) {
      const font = parseBdf(text);
      expect(font.glyphs.has(0x25b2) && font.glyphs.has(0x25bc), font.name).toBe(true); // ▲ ▼
    }
    // 4x6 boards use the arrow sprites (#19) instead.
    expect(parseBdf(font4x6).glyphs.has(0x25b2)).toBe(false);
  });
});
