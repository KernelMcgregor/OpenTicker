// Perf page (CLAUDE.md budget: under 2% CPU scrolling a strip, 60 fps at full screen).
// ?scene=strip (default): a 1920×48 strip at 16 rows. ?scene=board: the full window at 32 rows.
// Reports fps and main-thread busy time (the share of each second spent in our frame code, a
// proxy for CPU) in #stats and on window.perfResult.
import { DEFAULT_LED_STYLE } from "../src/led/compositor";
import { Scroller } from "../src/render/scroller";
import { DEMO_ITEMS, sceneRenderer } from "./scenes";

const scene = new URLSearchParams(location.search).get("scene") === "board" ? "board" : "strip";
const canvas = document.getElementById("perf") as HTMLCanvasElement | null;
const stats = document.getElementById("stats");
if (!canvas || !stats) throw new Error("perf page is missing elements");

// Repeat the demo items so the board is full of text.
const items = Array.from({ length: 6 }, () => DEMO_ITEMS).flat();
const draw = sceneRenderer(canvas, {
  name: scene,
  rows: scene === "board" ? 32 : 16,
  width: scene === "board" ? window.innerWidth : 1920,
  height: scene === "board" ? window.innerHeight : 48,
  style: DEFAULT_LED_STYLE,
  items,
});
const scroller = new Scroller();
scroller.setContentWidth(draw(0, new Date()));

let frames = 0;
let busy = 0;
let windowStart = performance.now();
let last = windowStart;
function frame(now: number): void {
  const t0 = performance.now();
  if (scroller.advance(now - last)) draw(scroller.offset, new Date());
  busy += performance.now() - t0;
  last = now;
  frames++;
  const elapsed = now - windowStart;
  if (elapsed >= 2000) {
    const result = {
      scene,
      fps: Math.round((frames * 1000) / elapsed),
      busyPct: Math.round((busy / elapsed) * 1000) / 10,
      size: `${canvas?.width}×${canvas?.height} device px`,
    };
    (window as unknown as { perfResult: typeof result }).perfResult = result;
    if (stats)
      stats.textContent = `${result.scene}: ${result.fps} fps · ${result.busyPct}% busy · ${result.size}`;
    frames = 0;
    busy = 0;
    windowStart = now;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
