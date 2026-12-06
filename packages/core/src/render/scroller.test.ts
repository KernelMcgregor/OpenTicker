import { describe, expect, it } from "vitest";
import { Scroller } from "./scroller";

describe("Scroller", () => {
  it("scrolls at the spec's default 32 LEDs per second", () => {
    expect(new Scroller().speed).toBe(32);
  });

  it("moves left at the speed in LEDs per second, in steps the frame loop can follow", () => {
    const s = new Scroller(40, 10);
    s.setContentWidth(1000);
    for (let i = 0; i < 60; i++) s.advance(1000 / 60);
    expect(s.offset).toBeCloseTo(40);
    expect(s.ledOffset).toBe(40);
  });

  it("asks for a redraw only when the whole-LED offset changes", () => {
    const s = new Scroller(40, 10);
    s.setContentWidth(1000);
    // At 60 fps, 40 LED/s is 0.67 LEDs a frame: two of every three frames move a whole LED.
    const dirty = Array.from({ length: 60 }, () => s.advance(1000 / 60)).filter(Boolean).length;
    expect(dirty).toBe(40);
  });

  it("gives the clean style the fractional offset", () => {
    const s = new Scroller(40, 10);
    s.setContentWidth(1000);
    s.advance(25); // 1 LED
    s.advance(12.5); // half an LED more
    expect(s.offset).toBeCloseTo(1.5);
    expect(s.ledOffset).toBe(1);
  });

  it("wraps after the content plus the gap", () => {
    const s = new Scroller(100, 20);
    s.setContentWidth(80); // period 100
    for (let i = 0; i < 11; i++) s.advance(100); // 110 LEDs
    expect(s.offset).toBeCloseTo(10);
  });

  it("holds still while paused", () => {
    const s = new Scroller(40, 10);
    s.setContentWidth(1000);
    s.paused = true;
    expect(s.advance(1000)).toBe(false);
    expect(s.offset).toBe(0);
  });

  it("clamps a long frame (sleep, hidden window) so the strip never jumps", () => {
    const s = new Scroller(40, 10);
    s.setContentWidth(1000);
    s.advance(60_000);
    expect(s.offset).toBeCloseTo(4); // 100 ms at 40 LED/s
  });

  it("ignores bad frame times and empty content", () => {
    const s = new Scroller(40, 0);
    expect(s.advance(16)).toBe(false); // no content, no gap: nothing to scroll
    s.setContentWidth(100);
    for (const dt of [Number.NaN, -5, 0]) expect(s.advance(dt)).toBe(false);
    expect(s.offset).toBe(0);
  });

  it("keeps its place inside a new, shorter period", () => {
    const s = new Scroller(100, 0);
    s.setContentWidth(1000);
    for (let i = 0; i < 5; i++) s.advance(100); // 50
    s.setContentWidth(30);
    expect(s.offset).toBeCloseTo(20);
  });
});
