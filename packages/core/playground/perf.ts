// Perf page (CLAUDE.md budget: under 2% CPU scrolling a strip, 60 fps at full screen).
// ?scene=strip (default): a 1920×48 strip at 16 rows. ?scene=board: the full window at 32 rows.
// ?scene=channels: TIMES and NEWS as channels (#63) on a 1920×96 strip at 32 rows, the default
// window; ?scene=channels-board: the same filling the window. ?scene=games and games-board: an
// NFL channel of matchup cards (#45), long enough to scroll, the same two ways. ?scene=quotes and
// quotes-board: a STOCKS channel (#52) whose prices all move every second, so each second repaints
// the tiles they're on and flashes them (Yahoo updates a quote every 15 to 30 s: a worst case).
// Uses the ticker window's paths (tiles moved by compositor animations), so no JavaScript runs per
// frame; CPU has to be read from the OS (Activity Monitor / top) on the browser or ticker process.
// This page reports the layout and paint time and the frame rate it sees.
import font9x15 from "../../../assets/fonts/9x15.bdf?raw";
import { parseBdf } from "../src/led/bdf";
import { Compositor } from "../src/led/compositor";
import { COLORS } from "../src/led/palette";
import { ChannelView } from "../src/render/channel-view";
import { LedStrip } from "../src/render/led-strip";
import { TapeView } from "../src/render/tape-view";
import { SAMPLE_GAMES } from "../src/testing/games";
import { SAMPLE_COINS, SAMPLE_STOCKS } from "../src/testing/quotes";
import { LADDER, SAMPLE_CLOCKS, SAMPLE_HEADLINES } from "../src/testing/specimens";
import { DEMO_ITEMS } from "./scenes";

const SCENES = [
  "strip",
  "board",
  "channels",
  "channels-board",
  "games",
  "games-board",
  "quotes",
  "quotes-board",
] as const;
const asked = new URLSearchParams(location.search).get("scene");
const scene = SCENES.find((s) => s === asked) ?? "strip";
const fills = scene.endsWith("board");
const box = document.getElementById("perf");
const stats = document.getElementById("stats");
if (!box || !stats) throw new Error("perf page is missing elements");
Object.assign(box.style, {
  position: "relative",
  overflow: "hidden",
  width: fills ? "100vw" : "1920px",
  height: fills ? "100vh" : scene === "strip" ? "48px" : "96px",
});

const compositor = () =>
  new Compositor((w, h) => {
    const layer = new OffscreenCanvas(w, h);
    const ctx = layer.getContext("2d");
    if (!ctx) throw new Error("no 2D offscreen canvas");
    return { image: layer, ctx };
  });

/** The tape on screen, in LEDs: its tiles together. */
function tapeCols(): number {
  const tape = (box as HTMLElement).querySelectorAll<HTMLCanvasElement>(
    "div > div > div > canvas[data-start]",
  );
  return [...tape].reduce((sum, c) => sum + c.width / (c.height / 32), 0);
}

/** Milliseconds the last quote update took: layout, repaint and flash. */
let updateMs = 0;

/** Lays the scene out and starts it moving; returns how many LEDs wide its tape is. */
function start(): number {
  if (scene !== "strip" && scene !== "board") {
    const view = new ChannelView(box as HTMLElement, 32, LADDER, compositor);
    view.setPaused(false);
    if (scene === "quotes" || scene === "quotes-board") {
      const quotes = [...SAMPLE_STOCKS, ...SAMPLE_COINS];
      const channel = (tick: number) => ({
        key: "stocks",
        label: "STOCKS",
        short: "MKT",
        color: COLORS.up,
        // Each price steps a cent up or down, so the card stays the same width.
        items: quotes.map((q) => ({ ...q, price: q.price + (tick % 2 === 0 ? 0 : 0.01) })),
      });
      let tick = 0;
      view.setChannels([channel(tick)]);
      setInterval(() => {
        const t = performance.now();
        view.setChannels([channel(++tick)]);
        updateMs = Math.round((performance.now() - t) * 10) / 10;
      }, 1000);
      return tapeCols();
    }
    const games = Array.from({ length: 3 }, () => SAMPLE_GAMES).flat();
    view.setChannels(
      scene === "games" || scene === "games-board"
        ? [{ key: "nfl", label: "NFL", short: "NFL", color: [255, 70, 60], items: games }]
        : [
            {
              key: "times",
              label: "TIMES",
              short: "TIME",
              color: [190, 150, 255],
              items: SAMPLE_CLOCKS,
            },
            {
              key: "news",
              label: "NEWS",
              short: "NEWS",
              color: COLORS.text,
              items: SAMPLE_HEADLINES,
            },
          ],
    );
    setInterval(() => view.tick(), 1000);
    return tapeCols();
  }
  const items = Array.from({ length: 6 }, () => DEMO_ITEMS).flat();
  const strip = new LedStrip(parseBdf(font9x15), scene === "board" ? 32 : 16);
  const view = new TapeView(box as HTMLElement, strip, compositor);
  view.layout(items);
  return strip.board.cols;
}

const t0 = performance.now();
const tapeLeds = start();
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
      updateMs,
      tapeLeds,
      tiles: box?.querySelectorAll("canvas").length,
    };
    (window as unknown as { perfResult: typeof result }).perfResult = result;
    if (stats) {
      stats.textContent = `${scene}: ${result.fps} fps · layout+paint ${paintMs} ms · update ${updateMs} ms · ${result.tapeLeds} LEDs in ${result.tiles} tiles`;
    }
    frames = 0;
    windowStart = now;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
