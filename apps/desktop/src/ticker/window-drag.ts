import { getCurrentWindow } from "@tauri-apps/api/window";
import { PressTracker } from "./press";
import { cursorFor, type ResizeDirection, resizeEdgeAt } from "./resize-edge";

/**
 * Lets the frameless ticker window be moved by dragging anywhere on `target`, and resized from an
 * invisible border along its edges and corners. A press that doesn't move is a click, passed to
 * `onClick` (an item may open); ⌥ / Alt held makes any press a drag (spec 1.2.1, #97).
 *
 * On macOS the window resizes natively from its edges (tao makes it `Borderless | Resizable`), and
 * tao doesn't support resize-dragging there, so only Windows and Linux use the JS border.
 */
export function enableWindowDrag(
  target: HTMLElement,
  onClick: (x: number, y: number) => void = () => {},
  nativeEdges = isMac(),
): void {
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

  const failed = (err: unknown) => console.error("window drag failed", err);
  const press = new PressTracker();
  target.addEventListener("mousedown", (e) => {
    const edge = edgeAt(e);
    const action = press.down({
      x: e.clientX,
      y: e.clientY,
      button: e.button,
      alt: e.altKey,
      edge,
    });
    if (action === "ignore") return;
    e.preventDefault();
    if (action === "resize" && edge) win.startResizeDragging(edge).catch(failed);
    else if (action === "drag") win.startDragging().catch(failed);
  });
  // On the window, not `target`, so a press that leaves it is still followed.
  window.addEventListener("mousemove", (e) => {
    if (press.move(e.clientX, e.clientY, e.buttons) === "drag") win.startDragging().catch(failed);
  });
  window.addEventListener("mouseup", (e) => {
    if (e.button === 0 && press.up() === "click") onClick(e.clientX, e.clientY);
  });
}

function isMac(): boolean {
  return navigator.userAgent.includes("Mac");
}
