// Whether a press on the ticker moves or resizes the window or is a click on an item (spec 1.2.1,
// #97). Pure, so it's tested without a window: `window-drag.ts` feeds it mouse events.
import type { ResizeDirection } from "./resize-edge";

/** How far (CSS px) the pointer must move with the button down before a press becomes a drag. */
export const DRAG_THRESHOLD = 4;

export interface Press {
  readonly x: number;
  readonly y: number;
  readonly button: number;
  /** ⌥ / Alt held: always move the window, never click. */
  readonly alt: boolean;
  /** The resize edge under the pointer, if any. */
  readonly edge: ResizeDirection | null;
}

export class PressTracker {
  /** Where a left press that may still become a click or a drag started. */
  private pending: { readonly x: number; readonly y: number } | null = null;

  /** A press: resize or drag now, wait to see whether it's a click or a drag, or ignore it. */
  down(press: Press): "resize" | "drag" | "wait" | "ignore" {
    this.pending = null;
    if (press.button !== 0) return "ignore";
    if (press.edge) return "resize";
    if (press.alt) return "drag";
    this.pending = { x: press.x, y: press.y };
    return "wait";
  }

  /** A move; `buttons` is the event's bitmask. Returns `"drag"` once, when a press becomes one. */
  move(x: number, y: number, buttons: number): "drag" | "none" {
    const start = this.pending;
    if (!start) return "none";
    if ((buttons & 1) === 0) {
      // The button came up outside the window: that press is over.
      this.pending = null;
      return "none";
    }
    if (Math.hypot(x - start.x, y - start.y) <= DRAG_THRESHOLD) return "none";
    this.pending = null;
    return "drag";
  }

  /** A release: `"click"` if the press never became a drag. */
  up(): "click" | "none" {
    const was = this.pending;
    this.pending = null;
    return was ? "click" : "none";
  }
}
