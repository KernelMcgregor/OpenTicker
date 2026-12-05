import { describe, expect, it } from "vitest";
import font5x7 from "../../../../assets/fonts/5x7.bdf?raw";
import { parseBdf } from "../led/bdf";
import { Framebuffer } from "../led/framebuffer";
import { ARROWS, WEATHER } from "../led/sprites";
import { drawText } from "../led/text";
import { type CleanCanvas, CleanTarget, LedTarget } from "./target";

// 5x7: every glyph advances 5 LEDs, 7 rows tall.
const font = parseBdf(font5x7);
const AMBER = [255, 176, 0] as const;

/** A canvas whose text is 10 px per character ("1" 4 px, other digits 6 px), recording draws. */
function fakeCanvas() {
  const calls: string[] = [];
  const width = (s: string) =>
    [...s].reduce((w, c) => w + (c >= "0" && c <= "9" ? (c === "1" ? 4 : 6) : 10), 0);
  const ctx = {
    font: "",
    fillStyle: "",
    textBaseline: "alphabetic",
    measureText: (s: string) => ({ width: width(s) }),
    fillText(s: string, x: number, y: number, max?: number) {
      calls.push(
        `text "${s}" ${+x.toFixed(2)},${y} max ${+(max ?? 0).toFixed(2)} ${ctx.fillStyle}`,
      );
    },
    fillRect(x: number, y: number, w: number, h: number) {
      calls.push(`rect ${x},${y} ${w}x${h} ${ctx.fillStyle}`);
    },
    clearRect() {
      calls.push("clear");
    },
  };
  return { ctx: ctx as unknown as CleanCanvas, calls, raw: ctx };
}

describe("LedTarget", () => {
  it("draws exactly what drawing into the framebuffer directly does", () => {
    const direct = new Framebuffer(40, 8);
    drawText(direct, 1, 0, "NYG 21", font, AMBER);
    const viaTarget = new Framebuffer(40, 8);
    const target = new LedTarget(viaTarget, font);
    expect(target.drawText(1, 0, "NYG 21", AMBER)).toBe(target.measureText("NYG 21"));
    expect(Array.from(viaTarget.data)).toEqual(Array.from(direct.data));
    expect([target.cols, target.rows]).toEqual([40, 8]);
  });

  it("draws icons with color options, and clears", () => {
    const fb = new Framebuffer(5, 5);
    const target = new LedTarget(fb, font);
    target.drawIcon(0, 0, ARROWS.up, { color: AMBER });
    expect(fb.get(2, 0)).toEqual(AMBER);
    target.clear();
    expect(fb.data.every((v) => v === 0)).toBe(true);
  });
});

describe("CleanTarget", () => {
  // 100 x 8 LEDs in a 1000 x 80 canvas: a 10 px pitch; the 5x7 font makes 50 px cells per char.
  const make = () => {
    const c = fakeCanvas();
    return { ...c, target: new CleanTarget(c.ctx, 100, 8, 1000, 80, font) };
  };

  it("sizes the system font from the LED font's height and the pitch", () => {
    const { raw } = make();
    expect(raw.font).toMatch(/^600 56px system-ui/); // 7 rows x 10 px x 80%
    expect(raw.textBaseline).toBe("middle");
  });

  it("measures with the LED font, so layout is identical in both styles", () => {
    const { target } = make();
    const led = new LedTarget(new Framebuffer(100, 8), font);
    for (const text of ["NYG 21", "AAPL 231.50", "", "😀"]) {
      expect(target.measureText(text)).toBe(led.measureText(text));
    }
  });

  it("draws text left-aligned in its LED cell, at the same position as the LED style", () => {
    const { target, calls } = make();
    expect(target.drawText(2, 0, "NYG", AMBER)).toBe(15);
    expect(calls).toEqual(['text "NYG" 20,35 max 30 rgb(255 176 0)']);
  });

  it("puts digits in fixed cells, so changing numbers never move", () => {
    const xs = (text: string) => {
      const { target, calls } = make();
      target.drawText(0, 0, text, AMBER);
      return calls.map((c) => Number(c.split(" ")[2]?.split(",")[0]));
    };
    // "1" is narrower than "8", but both sit centred in 6 px cells.
    expect(xs("11")).toEqual([1, 7]);
    expect(xs("88")).toEqual([0, 6]);
  });

  it("compresses text only when the system font would overflow the LED cell", () => {
    const narrow = fakeCanvas();
    // A 2 px pitch: "NYG" gets a 30 px cell (15 LEDs), exactly its natural 30 px width.
    const target = new CleanTarget(narrow.ctx, 100, 8, 200, 16, font);
    target.drawText(0, 0, "NYG", AMBER);
    expect(narrow.calls[0]).toMatch(/max 30 /); // 15 LEDs x 2 px; natural width 30: fits exactly
    const tight = fakeCanvas();
    new CleanTarget(tight.ctx, 100, 8, 100, 8, font).drawText(0, 0, "NYG", AMBER);
    expect(tight.calls[0]).toMatch(/max 15 /); // 1 px pitch: squeezed from 30 to 15
  });

  it("draws at sub-pixel positions for smooth scrolling", () => {
    const { target, calls } = make();
    target.drawText(2.5, 0, "A", AMBER);
    expect(calls[0]).toMatch(/^text "A" 25,/);
  });

  it("skips text wholly off the canvas", () => {
    const { target, calls } = make();
    expect(target.drawText(-20, 0, "OFF", AMBER)).toBe(15);
    expect(target.drawText(150, 0, "OFF", AMBER)).toBe(15);
    expect(calls).toEqual([]);
  });

  it("draws icons as whole-pixel squares on the grid, with color options", () => {
    const { target, calls } = make();
    target.drawIcon(1, 0, WEATHER.sun);
    expect(calls[0]).toBe("rect 40,0 10x10 rgb(255 196 0)"); // the sun's top pixel is at (3, 0)
    expect(calls).toHaveLength(WEATHER.sun.pixels.length);
    const mono = make();
    mono.target.drawIcon(0, 0, ARROWS.up, { color: AMBER });
    expect(mono.calls[0]).toMatch(/rgb\(255 176 0\)$/);
  });

  it("draws nothing at a zero pitch, and clears", () => {
    const zero = fakeCanvas();
    const target = new CleanTarget(zero.ctx, 100, 8, 0, 0, font);
    expect(target.drawText(0, 0, "NYG", AMBER)).toBe(15);
    target.clear();
    expect(zero.calls).toEqual(["clear"]);
  });
});
