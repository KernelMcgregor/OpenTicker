import { DEFAULT_LED_STYLE } from "../src/led/compositor";
import { Scroller } from "../src/render/scroller";
import { SCENES, sceneRenderer } from "./scenes";

const list = document.getElementById("scenes");
const board = document.getElementById("board") as HTMLCanvasElement | null;
const pauseButton = document.getElementById("pause");
if (!list || !board || !pauseButton) throw new Error("playground page is missing elements");

const running: { draw: (offset: number, now: Date) => number; scroller: Scroller }[] = [];

function add(canvas: HTMLCanvasElement, scene: (typeof SCENES)[number]): void {
  const draw = sceneRenderer(canvas, scene);
  const scroller = new Scroller();
  scroller.setContentWidth(draw(0, new Date()));
  running.push({ draw, scroller });
}

const params = new URLSearchParams(location.search);
if (params.has("board")) {
  // The full-window board: 32 rows, sized to the window; ?board&style=clean for the clean style.
  document.body.classList.add("board");
  add(board, {
    name: "board",
    rows: 32,
    width: window.innerWidth,
    height: window.innerHeight,
    style: params.get("style") === "clean" ? "clean" : DEFAULT_LED_STYLE,
  });
  // Simplest way to re-fit the board to a new window size.
  window.addEventListener("resize", () => location.reload());
} else {
  for (const scene of SCENES) {
    const wrap = document.createElement("div");
    wrap.className = "scene";
    const label = document.createElement("div");
    label.textContent = `${scene.name} — ${scene.width}×${scene.height}, ${scene.rows} rows`;
    const canvas = document.createElement("canvas");
    wrap.append(label, canvas);
    list.append(wrap);
    add(canvas, scene);
  }
}

let paused = false;
pauseButton.addEventListener("click", () => {
  paused = !paused;
  pauseButton.textContent = paused ? "Play" : "Pause";
});

let last = performance.now();
function frame(now: number): void {
  for (const { draw, scroller } of running) {
    scroller.paused = paused;
    if (scroller.advance(now - last)) draw(scroller.offset, new Date());
  }
  last = now;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
