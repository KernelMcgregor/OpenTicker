import { describe, expect, it } from "vitest";
import { Framebuffer } from "./framebuffer";
import { downsample, drawImage, fitSize, MAX_SOURCE_PIXELS, type RgbaImage } from "./image";

const AMBER = [0xff, 0xb0, 0x00] as const;

/** An image from a function of (x, y) to RGBA. */
function image(width: number, height: number, px: (x: number, y: number) => number[]): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(px(x, y), (y * width + x) * 4);
  return { width, height, data };
}

function ascii(fb: Framebuffer): string {
  const lines = [];
  for (let y = 0; y < fb.rows; y++) {
    let line = "";
    for (let x = 0; x < fb.cols; x++) line += fb.isLit(x, y) ? "#" : ".";
    lines.push(line);
  }
  return `\n${lines.join("\n")}\n`;
}

describe("fitSize", () => {
  it("keeps the aspect ratio inside the box", () => {
    expect(fitSize(500, 250, 16, 16)).toEqual({ width: 16, height: 8 });
    expect(fitSize(100, 400, 16, 16)).toEqual({ width: 4, height: 16 });
    expect(fitSize(1000, 1, 8, 8)).toEqual({ width: 8, height: 1 });
  });

  it("fills the limiting side exactly, never one short", () => {
    expect(fitSize(1, 49, 16, 16)).toEqual({ width: 1, height: 16 });
    expect(fitSize(1, 47, 24, 24)).toEqual({ width: 1, height: 24 });
    for (let w = 1; w < 120; w++) {
      for (const h of [7, 13, 49, 97]) {
        const fit = fitSize(w, h, 16, 16);
        expect(fit.width === 16 || fit.height === 16, `${w}x${h}`).toBe(true);
      }
    }
  });

  it("gives 0 x 0 for sizes that aren't positive whole numbers", () => {
    for (const [w, h, cols, rows] of [
      [0, 10, 16, 16],
      [10, Number.NaN, 16, 16],
      [-5, 10, 16, 16],
      [10, 10, 0, 16],
      [10, 10, Number.POSITIVE_INFINITY, 16],
    ]) {
      expect(fitSize(w ?? 0, h ?? 0, cols ?? 0, rows ?? 0)).toEqual({ width: 0, height: 0 });
    }
  });
});

describe("downsample", () => {
  it("averages the pixels each LED covers", () => {
    // 4x4: left half red, right half blue -> 2x2: red, blue.
    const src = image(4, 4, (x) => (x < 2 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const out = downsample(src, 2, 2);
    expect([out.width, out.height]).toEqual([2, 2]);
    expect(Array.from(out.data.slice(0, 8))).toEqual([255, 0, 0, 255, 0, 0, 255, 255]);
  });

  it("weights partial coverage on fractional scales", () => {
    // 3 pixels wide (0, 0, 255) into 2: LED 0 covers 1.5 dark pixels, LED 1 covers 0.5 dark + 1 bright.
    const src = image(3, 1, (x) => (x === 2 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const out = downsample(src, 2, 1);
    expect(out.data[0]).toBe(0);
    expect(out.data[4]).toBe(170); // 255 * 1 / 1.5
  });

  it("premultiplies alpha, so transparent pixels don't darken edges", () => {
    // White logo pixel next to a transparent *black* pixel: the LED stays white, half opaque.
    const src = image(2, 1, (x) => (x === 0 ? [255, 255, 255, 255] : [0, 0, 0, 0]));
    const out = downsample(src, 1, 1);
    expect(Array.from(out.data)).toEqual([255, 255, 255, 128]);
  });
});

describe("downsample with untrusted input", () => {
  it("returns an empty image for bad sizes or an oversized source", () => {
    const px = () => [255, 255, 255, 255];
    expect(downsample(image(1, 1, px), 0, 16).width).toBe(0);
    expect(downsample({ width: Number.NaN, height: 4, data: [] }, 16, 16).width).toBe(0);
    expect(downsample({ width: 4, height: 4, data: [] }, Number.POSITIVE_INFINITY, 16).width).toBe(
      0,
    );
    const huge = { width: MAX_SOURCE_PIXELS + 1, height: 1, data: [] };
    expect(downsample(huge, 16, 16)).toMatchObject({ width: 0, height: 0 });
  });

  it("treats missing bytes as transparent", () => {
    const out = downsample({ width: 2, height: 1, data: [255, 255, 255, 255] }, 2, 1);
    expect(Array.from(out.data)).toEqual([255, 255, 255, 255, 0, 0, 0, 0]);
  });
});

describe("drawImage", () => {
  // A 64x64 "logo": a ring with a bar through it, on transparency.
  const logo = image(64, 64, (x, y) => {
    const d = Math.hypot(x - 31.5, y - 31.5);
    const ring = d > 20 && d < 30;
    const bar = Math.abs(y - 31.5) < 5 && x > 8 && x < 56;
    return ring || bar ? [200, 30, 30, 255] : [0, 0, 0, 0];
  });

  it("draws a logo's silhouette at 16 rows, pixel for pixel", () => {
    const small = downsample(logo, 16, 16);
    const fb = new Framebuffer(16, 16);
    drawImage(fb, 0, 0, small, { color: AMBER });
    expect(ascii(fb)).toMatchSnapshot();
  });

  it("keeps the logo's colors in RGB mode", () => {
    const small = downsample(logo, 16, 16);
    const fb = new Framebuffer(16, 16);
    drawImage(fb, 0, 0, small);
    expect(fb.get(8, 8)).toEqual([200, 30, 30]); // on the bar
    expect(fb.isLit(0, 0)).toBe(false); // transparent corner
  });

  it("thresholds an opaque image by brightness in single-color mode", () => {
    // Opaque: a bright square on a dark background. Its shape shows, not a solid block.
    const photo = image(8, 8, (x, y) =>
      x >= 2 && x < 6 && y >= 2 && y < 6 ? [240, 240, 240, 255] : [20, 20, 20, 255],
    );
    const fb = new Framebuffer(8, 8);
    drawImage(fb, 0, 0, downsample(photo, 8, 8), { color: AMBER });
    expect(ascii(fb)).toBe(
      "\n........\n........\n..####..\n..####..\n..####..\n..####..\n........\n........\n",
    );
  });

  it("draws a dark logo on an opaque white background as the logo, not a negative", () => {
    const onWhite = image(8, 8, (x, y) =>
      y >= 3 && y < 5 && x >= 1 && x < 7 ? [200, 30, 30, 255] : [255, 255, 255, 255],
    );
    const fb = new Framebuffer(8, 8);
    drawImage(fb, 0, 0, downsample(onWhite, 8, 8), { color: AMBER });
    expect(ascii(fb)).toBe(
      "\n........\n........\n........\n.######.\n.######.\n........\n........\n........\n",
    );
  });

  it("lights a shapeless solid image fully", () => {
    const solid = image(4, 4, () => [90, 90, 90, 255]);
    const fb = new Framebuffer(4, 4);
    drawImage(fb, 0, 0, downsample(solid, 4, 4), { color: AMBER });
    expect(fb.data.every((v, i) => i % 3 === 2 || v > 0)).toBe(true);
  });

  it("clips and snaps to whole LEDs", () => {
    const dot = downsample(
      image(1, 1, () => [255, 255, 255, 255]),
      1,
      1,
    );
    const fb = new Framebuffer(3, 3);
    drawImage(fb, 2.8, -0.5, dot, { color: AMBER }); // snaps to (2, -1): off the top
    drawImage(fb, 1.9, 1.2, dot, { color: AMBER }); // snaps to (1, 1)
    expect(ascii(fb)).toBe("\n...\n.#.\n...\n");
  });
});
