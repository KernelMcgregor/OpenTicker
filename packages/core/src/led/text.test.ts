import { describe, expect, it } from "vitest";
import font4x6 from "../../../../assets/fonts/4x6.bdf?raw";
import font5x7 from "../../../../assets/fonts/5x7.bdf?raw";
import font5x8 from "../../../../assets/fonts/5x8.bdf?raw";
import font6x10 from "../../../../assets/fonts/6x10.bdf?raw";
import font9x15 from "../../../../assets/fonts/9x15.bdf?raw";
import { type BitmapFont, parseBdf } from "./bdf";
import { Framebuffer } from "./framebuffer";
import { drawText, measureText } from "./text";

const AMBER = [0xff, 0xb0, 0x00] as const;
const fonts: Record<string, BitmapFont> = {
  "4x6": parseBdf(font4x6),
  "5x7": parseBdf(font5x7),
  "5x8": parseBdf(font5x8),
  "6x10": parseBdf(font6x10),
  "9x15": parseBdf(font9x15),
};

/** The board as text: `#` for a lit LED, `.` for a dark one. The pixel-exact golden for text. */
function ascii(fb: Framebuffer): string {
  const lines = [];
  for (let y = 0; y < fb.rows; y++) {
    let line = "";
    for (let x = 0; x < fb.cols; x++) line += fb.isLit(x, y) ? "#" : ".";
    lines.push(line);
  }
  return `\n${lines.join("\n")}\n`;
}

function render(text: string, font: BitmapFont, x = 0): Framebuffer {
  const fb = new Framebuffer(measureText(text, font) + Math.ceil(Math.max(0, x)), font.height);
  drawText(fb, x, 0, text, font, AMBER);
  return fb;
}

describe("drawText", () => {
  it.each(Object.keys(fonts))("draws a score line in %s, pixel for pixel", (name) => {
    const font = fonts[name] as BitmapFont;
    expect(ascii(render("NYG 21", font))).toMatchSnapshot();
  });

  it("draws a three-digit score and a price with an arrow in 5x8", () => {
    expect(ascii(render("BOS 104 ▲2.5%", fonts["5x8"] as BitmapFont))).toMatchSnapshot();
  });

  it("returns the width it drew, the same as measureText", () => {
    const font = fonts["5x7"] as BitmapFont;
    const fb = new Framebuffer(100, 8);
    expect(drawText(fb, 0, 0, "AAPL ▲1.2%", font, AMBER)).toBe(measureText("AAPL ▲1.2%", font));
    expect(measureText("", font)).toBe(0);
  });

  it("puts every glyph on whole LEDs from any start position", () => {
    const font = fonts["5x7"] as BitmapFont;
    const at = (x: number) => {
      const fb = new Framebuffer(10, font.height);
      drawText(fb, x, 0.6, "1", font, AMBER);
      return ascii(fb);
    };
    expect(at(2.7)).toBe(at(2));
  });

  it("clips at the edges, so a scrolling item can start off-board", () => {
    const font = fonts["5x7"] as BitmapFont;
    const full = render("HI", font);
    const clipped = new Framebuffer(full.cols - 3, font.height);
    drawText(clipped, -3, 0, "HI", font, AMBER);
    // The clipped board shows the same LEDs, shifted 3 to the left.
    for (let y = 0; y < clipped.rows; y++) {
      for (let x = 0; x < clipped.cols; x++) {
        expect(clipped.isLit(x, y)).toBe(full.isLit(x + 3, y));
      }
    }
  });

  it("draws a fallback glyph for characters the font doesn't have", () => {
    const font = fonts["4x6"] as BitmapFont;
    const width = measureText("😀", font);
    expect(width).toBe(4); // one fallback glyph, not two halves of a surrogate pair
    expect(render("😀", font).data.some((v) => v > 0)).toBe(true);
  });
});
