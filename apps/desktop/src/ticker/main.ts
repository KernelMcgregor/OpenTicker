// The ticker window: plain TypeScript and Canvas, no framework. `TapeView` (packages/core) draws
// the strip once into canvas tiles and scrolls it with a compositor transform in whole-LED steps,
// so nothing runs per frame (#135).
import { Compositor, LedStrip, parseBdf, TapeView } from "@openticker/core";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import font9x15 from "../../../../assets/fonts/9x15.bdf?raw";
import { startPluginHost } from "../plugin-host/host";
import { DEMO_ITEMS } from "./demo-items";
import { enableWindowDrag } from "./window-drag";

/** The spec's default board: 16 LED rows, the 9x15 font. */
const ROWS = 16;

const strip = new LedStrip(parseBdf(font9x15), ROWS);
const view = new TapeView(
  document.body,
  strip,
  () =>
    new Compositor((width, height) => {
      const layer = new OffscreenCanvas(width, height);
      const ctx = layer.getContext("2d");
      if (!ctx) throw new Error("no 2D offscreen canvas");
      return { image: layer, ctx };
    }),
);

// When items start arriving from the core (Phase 3), call view.layout(items) on every update.
view.layout(DEMO_ITEMS);
window.addEventListener("resize", () => view.layout());

/** Moving to a monitor with another scale changes the pixel ratio without a resize event. */
function watchPixelRatio(): void {
  matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
    "change",
    () => {
      view.layout();
      watchPixelRatio();
    },
    { once: true },
  );
}
watchPixelRatio();

/** Clocks show minutes: repaint when the minute turns. */
function everyMinute(): void {
  view.tick();
  setTimeout(everyMinute, 60_000 - (Date.now() % 60_000) + 50);
}
everyMinute();

// Pause on hover (spec 2.1) and from the tray.
let hover = false;
let trayPaused = false;
const applyPause = () => view.setPaused(hover || trayPaused);
document.body.addEventListener("mouseenter", () => {
  hover = true;
  applyPause();
});
document.body.addEventListener("mouseleave", () => {
  hover = false;
  applyPause();
});

// Tauri only: the page also runs in a plain browser for screenshots and the playground.
if ("__TAURI_INTERNALS__" in window) {
  enableWindowDrag(document.body);
  const setTrayPaused = (paused: boolean) => {
    trayPaused = paused;
    applyPause();
    document.body.dataset.paused = String(paused);
  };
  // Pause from the tray (PAUSED_EVENT in src-tauri/src/tray.rs; keep the names in step), and the
  // current state on load, so a reloaded page matches the tray's checkmark (#100).
  // An event is newer than the startup reply, so once one arrives the reply is ignored.
  let heard = false;
  void listen<boolean>("ticker:paused", (event) => {
    heard = true;
    setTrayPaused(event.payload);
  });
  invoke<boolean>("ticker_paused")
    .then((paused) => {
      if (!heard) setTrayPaused(paused);
    })
    .catch((err: unknown) => console.error("reading the pause state failed", err));
}

// Plugins run in a worker; the core sends their fetches there (ADR 0014). Items reach the strip
// with the event bus (#31).
startPluginHost().catch((error: unknown) => console.error("the plugin host didn't start:", error));
