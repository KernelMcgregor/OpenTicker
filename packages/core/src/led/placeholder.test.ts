import { describe, expect, it } from "vitest";
import font4x6 from "../../../../assets/fonts/4x6.bdf?raw";
import font5x7 from "../../../../assets/fonts/5x7.bdf?raw";
import font6x10 from "../../../../assets/fonts/6x10.bdf?raw";
import font9x15 from "../../../../assets/fonts/9x15.bdf?raw";
import { parseBdf } from "./bdf";
import { Framebuffer } from "./framebuffer";
import { contrastRatio, ledSafe, parseHex } from "./palette";
import { drawBadge, drawTile, type PlaceholderFonts } from "./placeholder";

const fonts: PlaceholderFonts = {
  "4x6": parseBdf(font4x6),
  "5x7": parseBdf(font5x7),
  "6x10": parseBdf(font6x10),
  "9x15": parseBdf(font9x15),
};

/** The board as text, one letter per color (in order of first appearance), `.` for dark. */
function picture(fb: Framebuffer): string {
  const keys: string[] = [];
  const lines = [];
  for (let y = 0; y < fb.rows; y++) {
    let line = "";
    for (let x = 0; x < fb.cols; x++) {
      if (!fb.isLit(x, y)) {
        line += ".";
        continue;
      }
      const o = (y * fb.cols + x) * 3;
      const k = [fb.data[o], fb.data[o + 1], fb.data[o + 2]].join(",");
      if (!keys.includes(k)) keys.push(k);
      line += String.fromCharCode(65 + keys.indexOf(k));
    }
    lines.push(line);
  }
  const legend = keys.map((k, i) => `${String.fromCharCode(65 + i)} = ${k}`);
  return `\n${lines.join("\n")}\n${legend.join("\n")}\n`;
}

const colorAt = (fb: Framebuffer, x: number, y: number) => {
  const o = (y * fb.cols + x) * 3;
  return [fb.data[o], fb.data[o + 1], fb.data[o + 2]];
};

describe("drawBadge (golden)", () => {
  // Team colors as a source sends them; these are for testing only.
  const kc = { abbreviation: "KC", color: "#E31837", alternateColor: "#FFB81C" };
  const buf = { abbreviation: "BUF", color: "#00338D", alternateColor: "#C60C30" };

  it.each([24, 22, 14])("draws a team-color disc at %i LEDs", (size) => {
    const fb = new Framebuffer(size, size);
    drawBadge(fb, 0, 0, size, buf, fonts);
    expect(picture(fb)).toMatchSnapshot();
  });

  it("matches the reference matchup's 14-LED discs", () => {
    const fb = new Framebuffer(14, 30);
    drawBadge(fb, 0, 0, 14, kc, fonts);
    drawBadge(fb, 0, 16, 14, buf, fonts);
    expect(picture(fb)).toMatchSnapshot();
  });

  it("fills with the LED-safe color and rings with the alternate one", () => {
    const fb = new Framebuffer(24, 24);
    drawBadge(fb, 0, 0, 24, buf, fonts);
    const navy = parseHex(buf.color);
    const red = parseHex(buf.alternateColor);
    if (!navy || !red) throw new Error("bad color");
    expect(colorAt(fb, 6, 6)).toEqual([...ledSafe(navy)]);
    expect(colorAt(fb, 12, 0)).toEqual([...ledSafe(red)]);
    expect(fb.isLit(0, 0)).toBe(false);
  });

  it("rings in white when the alternate color is missing, black or too close", () => {
    for (const alternateColor of [undefined, "#000000", "#E3183A", "not a color"]) {
      const fb = new Framebuffer(24, 24);
      drawBadge(fb, 0, 0, 24, { abbreviation: "UGA", color: "#E31837", alternateColor }, fonts);
      expect(colorAt(fb, 12, 0), String(alternateColor)).toEqual([240, 240, 245]);
    }
  });

  it("fills with the alternate color, or gray, when the primary is missing or black", () => {
    const fb = new Framebuffer(24, 24);
    drawBadge(
      fb,
      0,
      0,
      24,
      { abbreviation: "X", color: "#000000", alternateColor: "#BA0C2F" },
      fonts,
    );
    const red = parseHex("#BA0C2F");
    if (!red) throw new Error("bad color");
    expect(colorAt(fb, 6, 6)).toEqual([...ledSafe(red)]);
    const gray = new Framebuffer(24, 24);
    drawBadge(gray, 0, 0, 24, { abbreviation: "X" }, fonts);
    expect(colorAt(gray, 6, 6)).toEqual([200, 200, 205]);
  });

  it("letters the disc in white or black, whichever reads on its fill (#242)", () => {
    /** The disc's fill and its letters' color: the other color inside the ring. */
    const lettering = (team: { abbreviation: string; color?: string; alternateColor?: string }) => {
      const fb = new Framebuffer(14, 14);
      drawBadge(fb, 0, 0, 14, team, fonts);
      const fill = colorAt(fb, 7, 2);
      // Inside the ring: only the fill and the letters.
      const seen = new Set<string>();
      for (let y = 4; y < 10; y++) for (let x = 4; x < 10; x++) seen.add(String(colorAt(fb, x, y)));
      seen.delete(String(fill));
      const [letters] = [...seen].map((k) => k.split(",").map(Number) as [number, number, number]);
      if (!letters) throw new Error("no letters");
      return { fill: fill as [number, number, number], letters };
    };
    // No colors (neutral gray), a light gold, a dark navy and a saturated red.
    for (const team of [
      { abbreviation: "AAA" },
      { abbreviation: "BOS", color: "#FFB81C", alternateColor: "#000000" },
      { abbreviation: "BUF", color: "#00338D", alternateColor: "#C60C30" },
      { abbreviation: "KC", color: "#E31837", alternateColor: "#FFB81C" },
    ]) {
      const { fill, letters } = lettering(team);
      expect(contrastRatio(letters, fill), team.abbreviation).toBeGreaterThanOrEqual(3);
    }
    // Team colors that already read keep the mockup's white letters.
    expect(lettering({ abbreviation: "KC", color: "#E31837" }).letters).toEqual([240, 240, 245]);
    expect(lettering({ abbreviation: "AAA" }).letters).toEqual([0, 0, 0]);
  });

  it("keeps a long abbreviation inside the disc", () => {
    const fb = new Framebuffer(30, 14);
    drawBadge(fb, 8, 0, 14, { abbreviation: "MICHIGAN STATE", color: "#18453B" }, fonts);
    for (let y = 0; y < 14; y++) {
      for (const x of [0, 7, 22, 29]) expect(fb.isLit(x, y)).toBe(false);
    }
  });
});

describe("drawTile (golden)", () => {
  it.each([24, 22, 14])("draws a lettermark tile at %i LEDs", (size) => {
    const fb = new Framebuffer(size, size);
    drawTile(fb, 0, 0, size, { symbol: "AAPL" }, fonts);
    expect(picture(fb)).toMatchSnapshot();
  });

  it("uses the brand color, LED-safe, and cuts the corners", () => {
    const fb = new Framebuffer(24, 24);
    drawTile(fb, 0, 0, 24, { symbol: "BTC-USD", color: "#7a4a0d" }, fonts);
    const brown = parseHex("#7a4a0d");
    if (!brown) throw new Error("bad color");
    expect(colorAt(fb, 1, 1)).toEqual([...ledSafe(brown)]);
    for (const [x, y] of [
      [0, 0],
      [23, 0],
      [0, 23],
      [23, 23],
    ] as const)
      expect(fb.isLit(x, y)).toBe(false);
    expect(fb.isLit(1, 0)).toBe(true);
  });

  it("letters the first letter or digit of the symbol", () => {
    const caret = new Framebuffer(24, 24);
    drawTile(caret, 0, 0, 24, { symbol: "^GSPC" }, fonts);
    const g = new Framebuffer(24, 24);
    drawTile(g, 0, 0, 24, { symbol: "g" }, fonts);
    expect(picture(caret)).toEqual(picture(g));
  });
});
