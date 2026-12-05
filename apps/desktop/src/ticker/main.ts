// The ticker window: plain TypeScript and Canvas, no framework. The renderer from
// packages/core draws here from Phase 2; for now it only keeps the canvas sized to the window.

const canvas = document.querySelector<HTMLCanvasElement>("#ticker");
if (!canvas) throw new Error("ticker canvas missing");

function resize(target: HTMLCanvasElement): void {
  const ratio = window.devicePixelRatio || 1;
  target.width = Math.round(target.clientWidth * ratio);
  target.height = Math.round(target.clientHeight * ratio);
}

resize(canvas);
window.addEventListener("resize", () => resize(canvas));
