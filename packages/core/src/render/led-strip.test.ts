import { describe, expect, it } from "vitest";
import font5x7 from "../../../../assets/fonts/5x7.bdf?raw";
import { parseBdf } from "../led/bdf";
import type { TickerItem } from "../types";
import { LedStrip } from "./led-strip";
import { renderPitch, scrollAnimation, tapeGeometry, tiles } from "./tape-view";

const font = parseBdf(font5x7);
const base = { source: "test", updatedAt: 0 };
const text = (t: string): TickerItem => ({ ...base, id: t, kind: "text", text: t });
const NOW = new Date("2026-12-05T12:00:30Z");

describe("tapeGeometry", () => {
  it("keeps the pitch a whole number of device pixels at every scale and odd size", () => {
    for (const dpr of [1, 1.25, 1.5, 2]) {
      for (const height of [24, 48, 50, 64, 77, 100]) {
        const g = tapeGeometry(960, height, dpr, 16);
        expect(Number.isInteger(g.devPitch), `${height}px @${dpr}`).toBe(true);
        // A scroll step is exactly one LED of whole device pixels.
        expect(g.stepCss * dpr).toBeCloseTo(g.devPitch);
        expect(g.canvasHeight).toBe(16 * g.devPitch);
        // Never taller than the window; centred to within a device pixel, on a whole one.
        expect(g.cssHeight).toBeLessThanOrEqual(height + 1e-9);
        expect(Number.isInteger(Math.round(g.cssTop * dpr * 1e6) / 1e6)).toBe(true);
        expect(Math.abs(g.cssTop - (height - g.cssHeight) / 2) * dpr).toBeLessThan(1);
      }
    }
  });

  it("shows only whole LEDs across, centred, at every scale and odd width", () => {
    for (const dpr of [1, 1.25, 1.5, 2]) {
      for (const width of [120, 487, 960, 961, 1439, 1920]) {
        const g = tapeGeometry(width, 101, dpr, 32);
        const at = `${width}px @${dpr}`;
        // Whole LEDs only, and never a whole one left out: the margin is under one LED.
        expect(g.cssWidth * dpr, at).toBeCloseTo(g.viewCols * g.devPitch);
        expect(g.cssWidth, at).toBeLessThanOrEqual(width + 1e-9);
        expect((width - g.cssWidth) * dpr, at).toBeLessThan(g.devPitch);
        // Centred to within a device pixel, on a whole one.
        expect(Number.isInteger(Math.round(g.cssLeft * dpr * 1e6) / 1e6), at).toBe(true);
        expect(Math.abs(g.cssLeft - (width - g.cssWidth) / 2) * dpr, at).toBeLessThan(1);
      }
    }
  });

  it("leaves out the partial LED at the right edge", () => {
    // 64 px at 16 rows, dpr 1: pitch 4; 961 px is 240.25 LEDs, so 240 columns, 1 px spare.
    expect(tapeGeometry(961, 64, 1, 16)).toMatchObject({
      devPitch: 4,
      viewCols: 240,
      cssWidth: 960,
      cssLeft: 0,
    });
    // 963 px: 3 px spare, so the LEDs start 1 px in.
    expect(tapeGeometry(963, 64, 1, 16)).toMatchObject({ viewCols: 240, cssLeft: 1 });
  });

  it("survives a tiny or empty window", () => {
    expect(tapeGeometry(0, 0, 0, 16)).toMatchObject({ devPitch: 1, viewCols: 1, ratio: 1 });
  });

  it("puts an odd leftover on a whole pixel, not half of one", () => {
    // 51 px at dpr 1: pitch 3, 48 px tall, 3 px left over -> top 1, not 1.5.
    expect(tapeGeometry(960, 51, 1, 16).cssTop).toBe(1);
  });
});

describe("renderPitch", () => {
  it("keeps the full pitch when the tape fits, and lowers it to fit the memory cap", () => {
    expect(renderPitch(3000, 16, 8)).toBe(8); // 3000 x 16 LEDs at 8 px: 49 MB
    // A 16-row strip at full screen, 2x: a 135 px pitch would need gigabytes.
    const pitch = renderPitch(1000, 16, 135);
    expect(pitch).toBeLessThan(135);
    expect(1000 * 16 * pitch * pitch * 4).toBeLessThanOrEqual(96 * 1024 * 1024);
    expect(renderPitch(10 ** 9, 16, 4)).toBe(1);
  });
});

describe("tiles", () => {
  it("splits a long tape into tiles no wider than the limit, covering every LED once", () => {
    const parts = tiles(5000, 6, 8192); // 1365 LEDs per tile
    expect(parts.every((t) => t.cols * 6 <= 8192)).toBe(true);
    expect(parts.reduce((sum, t) => sum + t.cols, 0)).toBe(5000);
    expect(parts.map((t) => t.start)).toEqual([0, 1365, 2730, 4095]);
  });
});

describe("scrollAnimation", () => {
  it("moves one loop in whole-LED steps at the speed", () => {
    const { keyframes, options } = scrollAnimation(400, 3, 40);
    expect(keyframes[1]?.transform).toBe("translateX(-1200px)");
    expect(options).toMatchObject({ duration: 10_000, easing: "steps(400)" });
  });
});

describe("LedStrip", () => {
  it("makes a tape of one loop plus the window plus one column", () => {
    const strip = new LedStrip(font, 8, 5);
    // "AB" is 10 LEDs; with a 5 LED gap the period is 15.
    expect(strip.layout(40, [text("AB")], NOW)).toBe(10);
    expect(strip.period).toBe(15);
    expect(strip.board.cols).toBe(15 + 40 + 1);
  });

  it("repeats short content so every offset shows a full window", () => {
    const strip = new LedStrip(font, 8, 5);
    strip.layout(40, [text("AB")], NOW);
    const lit = (col: number) => {
      for (let row = 0; row < 8; row++) if (strip.board.isLit(col, row)) return true;
      return false;
    };
    // Copies start every 15 LEDs: 0, 15, 30, 45.
    expect([0, 15, 30, 45].every((c) => lit(c + 1))).toBe(true);
  });

  it("repaints only when the minute changes", () => {
    const strip = new LedStrip(font, 8);
    const clock: TickerItem = {
      ...base,
      id: "c",
      kind: "clock",
      label: "X",
      tz: "UTC",
      hour12: true,
    };
    strip.layout(40, [clock], new Date("2026-12-05T09:59:10Z"));
    expect(strip.tick(new Date("2026-12-05T09:59:50Z"))).toBe("same");
    // "09:59 AM" -> "10:00 AM": same width (zero-padded), so a repaint, not a relayout.
    expect(strip.tick(new Date("2026-12-05T10:00:01Z"))).toBe("repaint");
    expect(strip.tickMs).toBe(60_000);
  });

  it("repaints every second while a clock shows seconds", () => {
    const strip = new LedStrip(font, 8);
    const clock: TickerItem = {
      ...base,
      id: "c",
      kind: "clock",
      label: "X",
      tz: "UTC",
      hour12: false,
      seconds: true,
    };
    strip.layout(40, [clock], new Date("2026-12-05T09:59:10.100Z"));
    expect(strip.tickMs).toBe(1_000);
    expect(strip.tick(new Date("2026-12-05T09:59:10.900Z"))).toBe("same");
    expect(strip.tick(new Date("2026-12-05T09:59:11.000Z"))).toBe("repaint");
    strip.layout(40, [{ ...clock, seconds: false }], new Date("2026-12-05T09:59:12Z"));
    expect(strip.tickMs).toBe(60_000);
    expect(strip.tick(new Date("2026-12-05T09:59:13Z"))).toBe("same");
  });
});

describe("LedStrip.itemAt", () => {
  it("finds the item under a tape column, in every loop, and nothing between items", () => {
    const strip = new LedStrip(font, 8, 10);
    // "AB" and "CD" in 5x7: 10 LEDs each, with "  ·  " (25 LEDs) between them.
    const [a, b] = [text("AB"), text("CD")];
    strip.layout(40, [a, b], NOW);
    expect(strip.period).toBe(10 + 25 + 10 + 10);
    expect(strip.itemAt(0)).toBe(a);
    expect(strip.itemAt(9)).toBe(a);
    expect(strip.itemAt(10)).toBeNull(); // the separator
    expect(strip.itemAt(35)).toBe(b);
    expect(strip.itemAt(44)).toBe(b);
    expect(strip.itemAt(45)).toBeNull(); // the gap
    // The next loop, across the seam.
    expect(strip.itemAt(55)).toBe(a);
    expect(strip.itemAt(55 + 35)).toBe(b);
    expect(strip.itemAt(-1)).toBeNull();
  });

  it("finds nothing on an empty strip", () => {
    const strip = new LedStrip(font, 8);
    strip.layout(40, [], NOW);
    expect(strip.itemAt(3)).toBeNull();
  });
});
