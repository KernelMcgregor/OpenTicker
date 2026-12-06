// TapeView in a real browser: tiles are whole device pixels, and the scroll is one animation.
import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import font9x15 from "../../../../assets/fonts/9x15.bdf?raw";
import { DEMO_ITEMS, GOLDEN_NOW } from "../../playground/scenes";
import { parseBdf } from "../led/bdf";
import { Compositor } from "../led/compositor";
import { LedStrip } from "./led-strip";
import { TapeView } from "./tape-view";

const compositor = () =>
  new Compositor((w, h) => {
    const layer = new OffscreenCanvas(w, h);
    const ctx = layer.getContext("2d");
    if (!ctx) throw new Error("no 2D offscreen canvas");
    return { image: layer, ctx };
  });

describe("TapeView", () => {
  it("draws the tape into whole-pixel tiles and scrolls it with one animation", () => {
    const box = document.createElement("div");
    Object.assign(box.style, {
      position: "relative",
      width: "960px",
      height: "50px",
      overflow: "hidden",
    });
    document.body.replaceChildren(box);
    const strip = new LedStrip(parseBdf(font9x15), 16);
    const view = new TapeView(box, strip, compositor);
    view.layout(DEMO_ITEMS, GOLDEN_NOW);

    const canvases = [...box.querySelectorAll("canvas")];
    expect(canvases.length).toBeGreaterThan(0);
    const pitch = Math.floor((50 * window.devicePixelRatio) / 16);
    for (const canvas of canvases) {
      expect(canvas.width % pitch).toBe(0);
      expect(canvas.height).toBe(16 * pitch);
    }
    // The tiles together hold the whole tape.
    expect(canvases.reduce((sum, c) => sum + c.width / pitch, 0)).toBe(strip.board.cols);
    const animations = box.getAnimations({ subtree: true });
    expect(animations).toHaveLength(1);
    view.setPaused(true);
    expect(animations[0]?.playState).toBe("paused");
  });

  it("holds its position while paused and continues from it", async () => {
    const box = document.createElement("div");
    Object.assign(box.style, { position: "relative", width: "480px", height: "48px" });
    document.body.replaceChildren(box);
    const view = new TapeView(box, new LedStrip(parseBdf(font9x15), 16), compositor);
    view.layout(DEMO_ITEMS, GOLDEN_NOW);
    const [animation] = box.getAnimations({ subtree: true });
    await new Promise((r) => setTimeout(r, 150));
    view.setPaused(true);
    await animation?.ready; // pausing settles on the next frame
    const held = Number(animation?.currentTime);
    await new Promise((r) => setTimeout(r, 150));
    expect(Number(animation?.currentTime)).toBe(held);
    view.setPaused(false);
    await new Promise((r) => setTimeout(r, 150));
    expect(Number(animation?.currentTime)).toBeGreaterThan(held);
  });

  it("finds the item under the pointer, wherever the scroll is", () => {
    const box = document.createElement("div");
    Object.assign(box.style, { position: "relative", width: "480px", height: "48px" });
    document.body.replaceChildren(box);
    const view = new TapeView(box, new LedStrip(parseBdf(font9x15), 16), compositor);
    view.layout(DEMO_ITEMS, GOLDEN_NOW);
    view.setPaused(true);
    const rect = box.getBoundingClientRect();
    const [animation] = box.getAnimations({ subtree: true });
    if (!animation) throw new Error("no animation");
    // At the start the first item (a clock) is under the left edge.
    animation.currentTime = 0;
    expect(view.itemAt(rect.left + 5, rect.top + 24)?.id).toBe(DEMO_ITEMS[0]?.id);
    // Above or below the LEDs is nothing.
    expect(view.itemAt(rect.left + 5, rect.top - 5)).toBeNull();
    // Scrolled so the second item sits under the same point: the hit follows the scroll. Find a
    // step where it does, from the first item's end onwards.
    const duration = Number(animation.effect?.getComputedTiming().duration);
    let found = false;
    for (let t = 0; t < duration && !found; t += duration / 200) {
      animation.currentTime = t;
      found = view.itemAt(rect.left + 5, rect.top + 24)?.id === DEMO_ITEMS[1]?.id;
    }
    expect(found).toBe(true);
    expect(Number(animation.currentTime)).toBeGreaterThan(0);
  });

  it("shows only whole LEDs in an off-grid window (golden)", async () => {
    document.body.style.margin = "0";
    // 488 x 101 at 32 rows: a 3 px pitch, so 162 columns (486 px) and 96 rows (96 px), with
    // 2 px and 5 px left over. Only whole LEDs show, centred on whole pixels; the rest is margin.
    const box = document.createElement("div");
    box.dataset.testid = "tape-off-grid";
    Object.assign(box.style, {
      position: "relative",
      width: "488px",
      height: "101px",
      overflow: "hidden",
      background: "#000",
    });
    document.body.replaceChildren(box);
    const view = new TapeView(box, new LedStrip(parseBdf(font9x15), 32), compositor);
    view.layout(DEMO_ITEMS, GOLDEN_NOW);
    view.setPaused(true);
    const [animation] = box.getAnimations({ subtree: true });
    if (animation) animation.currentTime = 0;

    const dpr = window.devicePixelRatio;
    const pitch = Math.floor((101 * dpr) / 32);
    const viewport = box.firstElementChild as HTMLElement;
    const shown = viewport.getBoundingClientRect();
    const outer = box.getBoundingClientRect();
    const cols = (shown.width * dpr) / pitch;
    expect(Number.isInteger(Math.round(cols * 1e6) / 1e6)).toBe(true);
    expect((shown.height * dpr) / pitch).toBeCloseTo(32);
    // Under one LED spare across, under a pixel per row down (one more would raise the pitch);
    // split evenly to within a device pixel.
    expect((outer.width - shown.width) * dpr).toBeLessThan(pitch);
    expect((outer.height - shown.height) * dpr).toBeLessThan(32);
    const left = (shown.left - outer.left) * dpr;
    const right = (outer.right - shown.right) * dpr;
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
    // The margin is no item: a click there hits nothing.
    expect(view.itemAt(outer.left + 0.5, outer.top + 50)).toBeNull();
    expect(view.itemAt(shown.left + 1, outer.top + 50)).not.toBeNull();

    await expect.element(page.getByTestId("tape-off-grid")).toMatchScreenshot("tape-off-grid");
  });
});
