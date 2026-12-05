import { describe, expect, it } from "vitest";
import font5x7 from "../../../../assets/fonts/5x7.bdf?raw";
import { parseBdf } from "../led/bdf";
import { Framebuffer } from "../led/framebuffer";
import { STALE_DOT } from "../led/sprites";
import type { TickerItem } from "../types";
import { paintStrip, STALE_BRIGHTNESS, STALE_MARK_GAP } from "./strip";
import { LedTarget } from "./target";

const font = parseBdf(font5x7);
const base = { source: "test", updatedAt: 0 };
const NOON_UTC = new Date("2026-12-05T12:00:00Z");

function ascii(fb: Framebuffer): string {
  const lines = [];
  for (let y = 0; y < fb.rows; y++) {
    let line = "";
    for (let x = 0; x < fb.cols; x++) line += fb.isLit(x, y) ? "#" : ".";
    lines.push(line);
  }
  return `\n${lines.join("\n")}\n`;
}

const items: TickerItem[] = [
  { ...base, id: "c", kind: "clock", label: "ROME", tz: "Europe/Rome", hour12: false },
  {
    ...base,
    id: "q",
    kind: "quote",
    symbol: "SPY",
    price: 598.12,
    change: -1.5,
    changePct: -0.25,
    marketState: "open",
  },
];

describe("paintStrip", () => {
  it("draws a stale item at half brightness with a mark after it, and only that item", () => {
    const [clock, quote] = items as [TickerItem, TickerItem];
    const brightest = (fb: Framebuffer, from: number, to: number) => {
      let max = 0;
      for (let x = from; x < to; x++)
        for (let y = 0; y < fb.rows; y++) {
          const i = (y * fb.cols + x) * 3;
          max = Math.max(max, fb.data[i] ?? 0, fb.data[i + 1] ?? 0, fb.data[i + 2] ?? 0);
        }
      return max;
    };
    const fresh = new Framebuffer(200, 8);
    const freshWidth = paintStrip(new LedTarget(fresh, font), [clock], 0, NOON_UTC);
    const dimmed = new Framebuffer(200, 8);
    const staleWidth = paintStrip(
      new LedTarget(dimmed, font),
      [clock],
      0,
      NOON_UTC,
      new Set([clock]),
    );
    // The mark sits right against the item, raised: lit at the top, nothing at the middle row
    // where the separator dot would be.
    expect(staleWidth - freshWidth).toBe(STALE_MARK_GAP + STALE_DOT.width);
    const markX = freshWidth + STALE_MARK_GAP;
    expect(dimmed.isLit(markX, 1)).toBe(true);
    expect(dimmed.isLit(markX, 4)).toBe(false);
    expect(brightest(dimmed, 0, freshWidth)).toBe(
      Math.round(brightest(fresh, 0, freshWidth) * STALE_BRIGHTNESS),
    );
    // Only the stale item dims: the quote after it is at full brightness.
    const both = new Framebuffer(400, 8);
    const end = paintStrip(
      new LedTarget(both, font),
      [clock, quote],
      0,
      NOON_UTC,
      new Set([clock]),
    );
    expect(brightest(both, end - 20, end)).toBeGreaterThan(200);
  });

  it("draws items in a row with separators, pixel for pixel", () => {
    const fb = new Framebuffer(150, 8);
    const target = new LedTarget(fb, font);
    paintStrip(target, items, 0, NOON_UTC);
    expect(ascii(fb)).toMatchSnapshot();
  });

  it("returns its width, and draws nothing when that's all off the board", () => {
    const fb = new Framebuffer(150, 8);
    const target = new LedTarget(fb, font);
    const width = paintStrip(target, items, 0, NOON_UTC);
    fb.clear();
    expect(paintStrip(target, items, fb.cols, NOON_UTC)).toBe(width); // measured, not drawn
    expect(fb.data.every((v) => v === 0)).toBe(true);
  });

  it("shows each clock's local time", () => {
    const fb = new Framebuffer(80, 8);
    const target = new LedTarget(fb, font);
    const rome = paintStrip(target, [items[0] as TickerItem], 0, NOON_UTC);
    // "ROME 13:00" in 5x7: 10 characters of 5 LEDs.
    expect(rome).toBe(50);
  });

  it("shows seconds when a clock asks for them", () => {
    const target = new LedTarget(new Framebuffer(10, 8), font);
    const clock: TickerItem = { ...(items[0] as TickerItem), seconds: true } as TickerItem;
    // "ROME 13:00:00": 13 characters of 5 LEDs.
    expect(paintStrip(target, [clock], 0, NOON_UTC)).toBe(65);
  });

  it("caps very long untrusted text and survives a bad time zone", () => {
    const target = new LedTarget(new Framebuffer(10, 8), font);
    const long: TickerItem = { ...base, id: "t", kind: "text", text: "A".repeat(5000) };
    expect(paintStrip(target, [long], 0, NOON_UTC)).toBe(160 * 5);
    const bad: TickerItem = {
      ...base,
      id: "b",
      kind: "clock",
      label: "X",
      tz: "Not/AZone",
      hour12: false,
    };
    expect(paintStrip(target, [bad], 0, NOON_UTC)).toBe("X --:--".length * 5);
  });

  it("leaves one separator, not two, around an unknown kind in the middle", () => {
    const target = new LedTarget(new Framebuffer(10, 8), font);
    const a: TickerItem = { ...base, id: "a", kind: "text", text: "A" };
    const b: TickerItem = { ...base, id: "b", kind: "text", text: "B" };
    const future = { ...base, id: "f", kind: "hologram" } as unknown as TickerItem;
    expect(paintStrip(target, [a, future, b], 0, NOON_UTC)).toBe(
      paintStrip(target, [a, b], 0, NOON_UTC),
    );
  });

  it("skips kinds it doesn't know instead of crashing", () => {
    const target = new LedTarget(new Framebuffer(10, 8), font);
    const future = { ...base, id: "f", kind: "hologram" } as unknown as TickerItem;
    expect(paintStrip(target, [future], 0, NOON_UTC)).toBe(0);
  });
});
