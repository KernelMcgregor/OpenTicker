// Perf page (CLAUDE.md budget: under 2% CPU scrolling a strip, 60 fps at full screen).
// ?scene=strip (default): a 1920×48 strip at 16 rows. ?scene=board: the full window at 32 rows.
// Uses the ticker window's path (TapeView: tiles scrolled by a compositor transform), so no
// JavaScript runs per frame; CPU has to be read from the OS (Activity Monitor / top) on the
// browser or ticker process. This page reports the paint time and the frame rate it sees.
import font9x15 from "../../../assets/fonts/9x15.bdf?raw";
import { parseBdf } from "../src/led/bdf";
import { Compositor } from "../src/led/compositor";
import { LedStrip } from "../src/render/led-strip";
import { TapeView } from "../src/render/tape-view";
import { DEMO_ITEMS } from "./scenes";

const scene = new URLSearchParams(location.search).get("scene") === "board" ? "board" : "strip";
const box = document.getElementById("perf");
const stats = document.getElementById("stats");
if (!box || !stats) throw new Error("perf page is missing elements");
Object.assign(box.style, {
  position: "relative",
  overflow: "hidden",
  width: scene === "board" ? "100vw" : "1920px",
  height: scene === "board" ? "100vh" : "48px",
});

const items = Array.from({ length: 6 }, () => DEMO_ITEMS).flat();
const strip = new LedStrip(parseBdf(font9x15), scene === "board" ? 32 : 16);
const view = new TapeView(
  box,
  strip,
  () =>
    new Compositor((w, h) => {
      const layer = new OffscreenCanvas(w, h);
      const ctx = layer.getContext("2d");
      if (!ctx) throw new Error("no 2D offscreen canvas");
      return { image: layer, ctx };
    }),
);
const t0 = performance.now();
view.layout(items);
const paintMs = Math.round((performance.now() - t0) * 10) / 10;

// Count frames only to report the rate (this loop costs a little itself).
let frames = 0;
let windowStart = performance.now();
function frame(now: number): void {
  frames++;
  if (now - windowStart >= 2000) {
    const result = {
      scene,
      fps: Math.round((frames * 1000) / (now - windowStart)),
      paintMs,
      tapeLeds: strip.board.cols,
      tiles: box?.querySelectorAll("canvas").length,
    };
    (window as unknown as { perfResult: typeof result }).perfResult = result;
    if (stats) {
      stats.textContent = `${scene}: ${result.fps} fps · layout+paint ${paintMs} ms · ${result.tapeLeds} LEDs in ${result.tiles} tiles`;
    }
    frames = 0;
    windowStart = now;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
