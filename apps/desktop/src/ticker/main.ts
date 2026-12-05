// The ticker window: plain TypeScript and Canvas, no framework. A requestAnimationFrame loop scrolls
// the items as an LED strip, drawing only when the whole-LED offset or the content changes.
import {
  Compositor,
  DEFAULT_LED_STYLE,
  Framebuffer,
  LedTarget,
  paintStrip,
  parseBdf,
  Scroller,
} from "@openticker/core";
import { listen } from "@tauri-apps/api/event";
import font9x15 from "../../../../assets/fonts/9x15.bdf?raw";
import { canvasSize } from "./canvas-size";
import { DEMO_ITEMS } from "./demo-items";
import { enableWindowDrag } from "./window-drag";

/** The spec's default board: 16 LED rows, the 9x15 font. */
const ROWS = 16;
const font = parseBdf(font9x15);
const items = DEMO_ITEMS;

const canvas = document.querySelector<HTMLCanvasElement>("#ticker");
if (!canvas) throw new Error("ticker canvas missing");
const ctx = canvas.getContext("2d");
if (!ctx) throw new Error("no 2D canvas");

const compositor = new Compositor((width, height) => {
  const layer = new OffscreenCanvas(width, height);
  const layerCtx = layer.getContext("2d");
  if (!layerCtx) throw new Error("no 2D offscreen canvas");
  return { image: layer, ctx: layerCtx };
});
const scroller = new Scroller();
let fb = new Framebuffer(1, ROWS);
let target = new LedTarget(fb, font);
let dirty = true;
let hover = false;
let trayPaused = false;

/** Sizes the canvas and the board to the window. */
function resize(): void {
  if (!canvas) return;
  const { width, height } = canvasSize(
    canvas.clientWidth,
    canvas.clientHeight,
    window.devicePixelRatio,
  );
  canvas.width = width;
  canvas.height = height;
  fb = Framebuffer.forWindow(canvas.clientWidth, canvas.clientHeight, ROWS);
  target = new LedTarget(fb, font);
  // Measure by painting just off the board (nothing is drawn there). When items start arriving
  // from the core (Phase 3), re-measure on every update, or the wrap point goes stale.
  scroller.setContentWidth(paintStrip(target, items, fb.cols, new Date()));
  dirty = true;
}

let lastFrame = performance.now();
let lastMinute = -1;
function frame(now: number): void {
  dirty = scroller.advance(now - lastFrame) || dirty;
  lastFrame = now;
  // Clocks show minutes, which change even when the strip is paused.
  const minute = Math.floor(Date.now() / 60_000);
  if (minute !== lastMinute) {
    lastMinute = minute;
    dirty = true;
  }
  if (dirty && ctx && canvas) {
    dirty = false;
    fb.clear();
    const clock = new Date();
    const x = -scroller.ledOffset;
    paintStrip(target, items, x, clock);
    // Repeat until the board is filled, so it wraps seamlessly even when the content is short.
    for (let px = x + scroller.period; scroller.period > 0 && px < fb.cols; px += scroller.period) {
      paintStrip(target, items, px, clock);
    }
    compositor.draw(ctx, fb, DEFAULT_LED_STYLE, canvas.width, canvas.height);
  }
  requestAnimationFrame(frame);
}

resize();
window.addEventListener("resize", resize);
/** Moving to a monitor with another scale changes the pixel ratio without a resize event. */
function watchPixelRatio(): void {
  matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
    "change",
    () => {
      resize();
      watchPixelRatio();
    },
    { once: true },
  );
}
watchPixelRatio();
// Pause on hover (spec 2.1).
document.body.addEventListener("mouseenter", () => {
  hover = true;
  scroller.paused = hover || trayPaused;
});
document.body.addEventListener("mouseleave", () => {
  hover = false;
  scroller.paused = hover || trayPaused;
});
requestAnimationFrame(frame);

// Tauri only: the page also runs in a plain browser for screenshots and the playground.
if ("__TAURI_INTERNALS__" in window) {
  enableWindowDrag(document.body);
  // Pause from the tray (PAUSED_EVENT in src-tauri/src/tray.rs; keep the names in step).
  void listen<boolean>("ticker:paused", (event) => {
    trayPaused = event.payload;
    scroller.paused = hover || trayPaused;
    document.body.dataset.paused = String(event.payload);
  });
}
