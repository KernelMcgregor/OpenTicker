import { getCurrentWindow } from "@tauri-apps/api/window";
import { cursorFor, type ResizeDirection, resizeEdgeAt } from "./resize-edge";

/**
 * Lets the frameless ticker window be moved by dragging anywhere on `target`, and resized from an
 * invisible border along its edges and corners.
 *
 * On macOS the window resizes natively from its edges (tao makes it `Borderless | Resizable`), and
 * tao doesn't support resize-dragging there, so only Windows and Linux use the JS border.
 */
export function enableWindowDrag(target: HTMLElement, nativeEdges = isMac()): void {
  const win = getCurrentWindow();
  const edgeAt = (e: MouseEvent): ResizeDirection | null =>
    nativeEdges ? null : resizeEdgeAt(e.clientX, e.clientY, window.innerWidth, window.innerHeight);

  let shownEdge: ResizeDirection | null = null;
  target.addEventListener("mousemove", (e) => {
    const edge = edgeAt(e);
    if (edge === shownEdge) return;
    shownEdge = edge;
    target.style.cursor = cursorFor(edge);
  });

  target.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const edge = edgeAt(e);
    const started = edge ? win.startResizeDragging(edge) : win.startDragging();
    started.catch((err: unknown) => console.error("window drag failed", err));
  });
}

function isMac(): boolean {
  return navigator.userAgent.includes("Mac");
}
