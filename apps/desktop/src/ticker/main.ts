// The ticker window: plain TypeScript and Canvas, no framework. The renderer from
// packages/core draws here from Phase 2; for now it only keeps the canvas sized to the window.
import { canvasSize } from "./canvas-size";
import { enableWindowDrag } from "./window-drag";

const canvas = document.querySelector<HTMLCanvasElement>("#ticker");
if (!canvas) throw new Error("ticker canvas missing");

function resize(target: HTMLCanvasElement): void {
  const { width, height } = canvasSize(
    target.clientWidth,
    target.clientHeight,
    window.devicePixelRatio,
  );
  target.width = width;
  target.height = height;
}

resize(canvas);
window.addEventListener("resize", () => resize(canvas));
enableWindowDrag(document.body);
