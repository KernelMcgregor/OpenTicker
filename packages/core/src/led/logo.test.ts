// ledLogo on synthetic images only: real logos are trademarks and never enter the repo
// (docs/logos.md, "Rules").
import { describe, expect, it } from "vitest";
import type { Rgb } from "./framebuffer";
import type { LedImage, RgbaImage } from "./image";
import { LOGO_COLORS, ledLogo, NEAR_BLACK_LIFT } from "./logo";
import { ledSafe, parseHex } from "./palette";

/** An image from a function of (x, y) to RGBA. */
function image(width: number, height: number, px: (x: number, y: number) => number[]): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(px(x, y), (y * width + x) * 4);
  return { width, height, data };
}

const at = (img: LedImage, x: number, y: number): Rgb | null => {
  const o = (y * img.width + x) * 4;
  return (img.data[o + 3] ?? 0) === 0
    ? null
    : [img.data[o] ?? 0, img.data[o + 1] ?? 0, img.data[o + 2] ?? 0];
};

/** The distinct colors of the lit LEDs. */
function colors(img: LedImage): Set<string> {
  const out = new Set<string>();
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const c = at(img, x, y);
      if (c) out.add(c.join(","));
    }
  return out;
}

/** The logo as text, one letter per color (in order of first appearance), `.` for off. */
function picture(img: LedImage): string {
  const keys: string[] = [];
  const lines = [];
  for (let y = 0; y < img.height; y++) {
    let line = "";
    for (let x = 0; x < img.width; x++) {
      const c = at(img, x, y);
      if (!c) {
        line += ".";
        continue;
      }
      const k = c.join(",");
      if (!keys.includes(k)) keys.push(k);
      line += String.fromCharCode(65 + keys.indexOf(k));
    }
    lines.push(line);
  }
  const legend = keys.map((k, i) => `${String.fromCharCode(65 + i)} = ${k}`);
  return `\n${lines.join("\n")}\n${legend.join("\n")}\n`;
}

/** Saturation +15% as docs/logos.md has it, for checking. */
const saturated = (c: Rgb): Rgb => {
  const g = (c[0] + c[1] + c[2]) / 3;
  return c.map((v) => Math.min(255, Math.max(0, Math.round(g + (v - g) * 1.15)))) as unknown as Rgb;
};

const RED = [220, 30, 40, 255];
const CLEAR = [0, 0, 0, 0];

describe("ledLogo", () => {
  it("gives null when there's nothing to draw", () => {
    expect(
      ledLogo(
        image(40, 40, () => CLEAR),
        24,
      ),
    ).toBeNull();
    expect(
      ledLogo(
        image(0, 0, () => RED),
        24,
      ),
    ).toBeNull();
    expect(
      ledLogo(
        image(10, 10, () => RED),
        0,
      ),
    ).toBeNull();
    expect(
      ledLogo(
        image(10, 10, () => RED),
        2.5,
      ),
    ).toBeNull();
    expect(ledLogo({ width: 5000, height: 5000, data: new Uint8ClampedArray(0) }, 24)).toBeNull();
    // Only faint pixels: trimmed to something, but no LED reaches half opacity.
    expect(
      ledLogo(
        image(40, 40, () => [255, 255, 255, 40]),
        24,
      ),
    ).toBeNull();
  });

  it("trims transparent borders so the logo fills the box", () => {
    const small = image(100, 100, (x, y) => (x >= 45 && x < 55 && y >= 45 && y < 55 ? RED : CLEAR));
    const led = ledLogo(small, 24);
    expect(led).not.toBeNull();
    if (!led) return;
    expect([led.width, led.height]).toEqual([24, 24]);
    for (const [x, y] of [
      [0, 0],
      [23, 23],
      [12, 12],
    ] as const)
      expect(at(led, x, y)).not.toBeNull();
  });

  it("keeps the aspect ratio and centers in the box", () => {
    const wide = ledLogo(
      image(200, 100, () => RED),
      24,
    );
    if (!wide) throw new Error("expected a logo");
    const lit = (y: number) => at(wide, 12, y) !== null;
    expect([lit(5), lit(6), lit(17), lit(18)]).toEqual([false, true, true, false]);
    const tall = ledLogo(
      image(50, 100, () => RED),
      14,
      14,
    );
    if (!tall) throw new Error("expected a logo");
    expect([at(tall, 2, 7), at(tall, 3, 7), at(tall, 9, 7), at(tall, 10, 7)].map(Boolean)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it("turns each LED on or off at half opacity, composited over black", () => {
    // Left half opaque, right half under 50%: a hard edge, no faint LEDs.
    const img = image(48, 24, (x) => (x < 24 ? [255, 255, 255, 255] : [255, 255, 255, 120]));
    const led = ledLogo(img, 24, 24);
    if (!led) throw new Error("expected a logo");
    expect(at(led, 5, 12)).not.toBeNull();
    expect(at(led, 18, 12)).toBeNull();
    for (let i = 0; i < led.width * led.height; i++) {
      expect([0, 255]).toContain(led.data[i * 4 + 3]);
      expect(led.mask[i]).toBe(led.data[i * 4 + 3] === 255 ? 1 : 0);
    }
  });

  it("lifts near-black to dark gray and dark colors to LED-safe", () => {
    // A navy disc with a black center, so the edge (navy) isn't dark and needs no outline.
    const navy = [0x0b, 0x22, 0x65, 255];
    const img = image(24, 24, (x, y) => {
      const d = Math.hypot(x - 11.5, y - 11.5);
      return d < 4 ? [5, 5, 5, 255] : d < 12 ? navy : CLEAR;
    });
    const led = ledLogo(img, 24);
    if (!led) throw new Error("expected a logo");
    expect(at(led, 12, 12)).toEqual(saturated(NEAR_BLACK_LIFT));
    const lifted = ledSafe([0x0b, 0x22, 0x65]);
    expect(Math.max(...lifted)).toBe(200);
    expect(at(led, 12, 3)).toEqual(saturated(lifted));
  });

  it("raises saturation 15%", () => {
    const led = ledLogo(
      image(8, 8, () => [220, 110, 110, 255]),
      8,
    );
    if (!led) throw new Error("expected a logo");
    expect(at(led, 4, 4)).toEqual([231, 105, 105]);
  });

  it(`keeps at most ${LOGO_COLORS} colors`, () => {
    // A hue sweep: 96 different colors in.
    const sweep = image(96, 96, (x, y) => [x * 2 + 40, y * 2 + 40, 255 - x - y, 255]);
    const led = ledLogo(sweep, 24);
    if (!led) throw new Error("expected a logo");
    const n = colors(led).size;
    expect(n).toBeGreaterThan(4);
    expect(n).toBeLessThanOrEqual(LOGO_COLORS);
    // Few colors in, the same few out: flat areas stay flat.
    const flag = ledLogo(
      image(30, 30, (x) =>
        x < 10 ? [230, 0, 0, 255] : x < 20 ? [240, 240, 240, 255] : [0, 0, 230, 255],
      ),
      15,
    );
    if (!flag) throw new Error("expected a logo");
    expect(colors(flag).size).toBe(3);
  });

  it("outlines a logo whose edge is mostly dark, in the given color or white", () => {
    const black = image(32, 32, (x, y) =>
      Math.hypot(x - 15.5, y - 15.5) < 15 ? [0, 0, 0, 255] : CLEAR,
    );
    const white = ledLogo(black, 14);
    if (!white) throw new Error("expected a logo");
    expect(picture(white)).toMatchSnapshot();
    const gold = parseHex("#ffb81c");
    if (!gold) throw new Error("bad color");
    const goldOutline = ledLogo(black, 14, 14, { outline: gold });
    if (!goldOutline) throw new Error("expected a logo");
    expect(colors(goldOutline)).toContain(gold.join(","));
    // A bright logo gets no outline: it fills the box, and every LED is a red.
    const red = ledLogo(
      image(32, 32, (x, y) => (Math.hypot(x - 15.5, y - 15.5) < 15 ? RED : CLEAR)),
      14,
    );
    if (!red) throw new Error("expected a logo");
    expect(at(red, 0, 7)).not.toBeNull();
    for (const c of colors(red)) {
      const [r = 0, g = 0, b = 0] = c.split(",").map(Number);
      expect(r).toBeGreaterThan(g + b);
    }
  });

  it("draws a synthetic logo the same at every size (golden)", () => {
    // A ring with a bar through it, two colors, and a soft edge.
    const logo = image(96, 96, (x, y) => {
      const d = Math.hypot(x - 47.5, y - 47.5);
      if (Math.abs(y - 47.5) < 8 && x > 10 && x < 86) return [250, 200, 20, 255];
      if (d < 44 && d > 30) return [20, 60, 150, 255];
      if (d >= 44 && d < 46) return [20, 60, 150, 128];
      return CLEAR;
    });
    for (const size of [24, 22, 14]) {
      const led = ledLogo(logo, size);
      if (!led) throw new Error("expected a logo");
      expect(picture(led)).toMatchSnapshot(`${size}x${size}`);
    }
  });
});
