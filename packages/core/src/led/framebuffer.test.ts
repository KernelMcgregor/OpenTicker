import { describe, expect, it } from "vitest";
import { Framebuffer } from "./framebuffer";

const AMBER = [0xff, 0xb0, 0x00] as const;
const OFF = [0, 0, 0] as const;

describe("Framebuffer.forWindow", () => {
  it("fits whole LEDs: rows from settings, cols from the pitch", () => {
    // 960 x 48 at 16 rows: a 3 px pitch, so 320 columns.
    const fb = Framebuffer.forWindow(960, 48, 16);
    expect([fb.cols, fb.rows]).toEqual([320, 16]);
    expect(fb.data.length).toBe(320 * 16 * 3);
  });

  it("drops the partial column at the right edge", () => {
    // 100 x 24 at 8 rows: a 3 px pitch, 100 / 3 = 33.3, so 33 whole columns.
    expect(Framebuffer.forWindow(100, 24, 8).cols).toBe(33);
  });

  it("supports 8, 16 and 32 rows, with a fractional pitch", () => {
    // 1000 x 50 at 32 rows: a 1.5625 px pitch, 1000 / 1.5625 = 640 columns.
    expect(Framebuffer.forWindow(1000, 50, 32).cols).toBe(640);
    expect(Framebuffer.forWindow(1000, 50, 8).cols).toBe(160);
  });

  it("has at least one column, even in a sliver of a window", () => {
    expect(Framebuffer.forWindow(1, 48, 16).cols).toBe(1);
  });

  it("survives empty, minimized and nonsense window sizes", () => {
    for (const [w, h] of [
      [960, 0],
      [0, 0],
      [960, -10],
      [Number.NaN, 48],
      [960, Number.NaN],
    ] as const) {
      const fb = Framebuffer.forWindow(w, h, 16);
      expect([fb.cols, fb.rows]).toEqual([1, 16]);
    }
  });
});

describe("Framebuffer drawing", () => {
  it("starts dark, and sets and gets one LED", () => {
    const fb = new Framebuffer(10, 8);
    expect(fb.get(3, 2)).toEqual(OFF);
    expect(fb.isLit(3, 2)).toBe(false);
    fb.set(3, 2, AMBER);
    expect(fb.get(3, 2)).toEqual(AMBER);
    expect(fb.isLit(3, 2)).toBe(true);
    // Only that LED.
    expect(fb.data.filter((v) => v !== 0).length).toBe(2); // 0xff and 0xb0; blue is 0
  });

  it("ignores writes off the grid instead of wrapping", () => {
    const fb = new Framebuffer(10, 8);
    for (const [x, y] of [
      [-1, 0],
      [10, 0],
      [0, -1],
      [0, 8],
      [10, 7],
    ] as const) {
      fb.set(x, y, AMBER);
    }
    expect(fb.data.every((v) => v === 0)).toBe(true);
    expect(fb.get(10, 0)).toBeUndefined();
    expect(fb.isLit(-1, -1)).toBe(false);
  });

  it("snaps fractional coordinates down to the LED they fall in", () => {
    const fb = new Framebuffer(10, 8);
    fb.set(2.9, 4.2, AMBER);
    expect(fb.get(2, 4)).toEqual(AMBER);
    expect(fb.get(2.5, 4.99)).toEqual(AMBER);
  });

  it("treats NaN coordinates as off the grid", () => {
    const fb = new Framebuffer(4, 4);
    const v = fb.version;
    fb.set(Number.NaN, 1, AMBER);
    expect(fb.version).toBe(v);
    expect(fb.get(Number.NaN, 1)).toBeUndefined();
  });

  it("clamps color channels to 0-255", () => {
    const fb = new Framebuffer(2, 2);
    fb.set(0, 0, [300, -20, 127.6]);
    expect(fb.get(0, 0)).toEqual([255, 0, 128]);
  });

  it("fills a rectangle clipped to the grid", () => {
    const fb = new Framebuffer(10, 8);
    fb.fillRect(8, 6, 5, 5, AMBER); // runs off the bottom right
    const lit = [];
    for (let y = 0; y < fb.rows; y++)
      for (let x = 0; x < fb.cols; x++) if (fb.isLit(x, y)) lit.push(`${x},${y}`);
    expect(lit).toEqual(["8,6", "9,6", "8,7", "9,7"]);
  });

  it("snaps fractional sizes down and ignores empty or negative ones", () => {
    const fb = new Framebuffer(10, 8);
    fb.fillRect(0, 0, 2.5, 1, AMBER);
    expect([fb.isLit(1, 0), fb.isLit(2, 0)]).toEqual([true, false]);
    const v = fb.version;
    fb.fillRect(5, 5, -3, 2, AMBER);
    fb.fillRect(5, 5, 0, 2, AMBER);
    expect(fb.version).toBe(v);
  });

  it("clears to dark or to a color", () => {
    const fb = new Framebuffer(4, 2);
    fb.fillRect(0, 0, 4, 2, AMBER);
    fb.clear();
    expect(fb.data.every((v) => v === 0)).toBe(true);
    fb.clear(AMBER);
    expect(fb.get(3, 1)).toEqual(AMBER);
  });
});

describe("Framebuffer.version", () => {
  it("goes up when something changes, so the frame loop can skip unchanged frames", () => {
    const fb = new Framebuffer(4, 2);
    const v0 = fb.version;
    fb.set(1, 1, AMBER);
    const v1 = fb.version;
    expect(v1).toBeGreaterThan(v0);
    fb.set(1, 1, AMBER); // same color: no change
    fb.set(99, 99, AMBER); // off the grid: no change
    expect(fb.version).toBe(v1);
    fb.clear();
    const v2 = fb.version;
    expect(v2).toBeGreaterThan(v1);
    fb.clear(); // already dark: no change
    fb.fillRect(0, 0, 4, 2, OFF);
    expect(fb.version).toBe(v2);
  });

  it("counts direct writes to data once they're marked", () => {
    const fb = new Framebuffer(4, 2);
    const v = fb.version;
    fb.data[0] = 255;
    expect(fb.version).toBe(v);
    fb.markChanged();
    expect(fb.version).toBe(v + 1);
    expect(fb.isLit(0, 0)).toBe(true);
  });
});
