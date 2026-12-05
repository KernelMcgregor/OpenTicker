// TapeView in a real browser: tiles are whole device pixels, and the scroll is one animation.
import { describe, expect, it } from "vitest";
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
});
