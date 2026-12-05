// The ticker window: plain TypeScript and Canvas, no framework. The renderer from
// packages/core draws here from Phase 2; for now it only keeps the canvas sized to the window.
import { listen } from "@tauri-apps/api/event";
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

// Pause from the tray (PAUSED_EVENT in src-tauri/src/tray.rs; keep the names in step). The
// renderer reads this from Phase 2; for now it's only recorded.
void listen<boolean>("ticker:paused", (event) => {
  document.body.dataset.paused = String(event.payload);
});
