import type { Window } from "@tauri-apps/api/window";

/** The edge or corner a resize starts from, as Tauri's `startResizeDragging` takes it. */
export type ResizeDirection = Parameters<Window["startResizeDragging"]>[0];

/** Width of the invisible resize border, in CSS pixels. */
export const RESIZE_BORDER = 6;

/**
 * The resize edge or corner under (`x`, `y`) in a `width` x `height` window, or `null` when the
 * point is inside, where a press drags the window instead. The border shrinks on tiny windows so
 * at least half of each side stays draggable.
 */
export function resizeEdgeAt(
  x: number,
  y: number,
  width: number,
  height: number,
  border = RESIZE_BORDER,
): ResizeDirection | null {
  const b = Math.min(border, Math.floor(Math.min(width, height) / 4));
  const north = y < b;
  const south = y >= height - b;
  const west = x < b;
  const east = x >= width - b;
  if (north && west) return "NorthWest";
  if (north && east) return "NorthEast";
  if (south && west) return "SouthWest";
  if (south && east) return "SouthEast";
  if (north) return "North";
  if (south) return "South";
  if (west) return "West";
  if (east) return "East";
  return null;
}

const CURSORS: Record<ResizeDirection, string> = {
  North: "ns-resize",
  South: "ns-resize",
  East: "ew-resize",
  West: "ew-resize",
  NorthWest: "nwse-resize",
  SouthEast: "nwse-resize",
  NorthEast: "nesw-resize",
  SouthWest: "nesw-resize",
};

/** The CSS cursor for a resize edge, or the default (move) cursor inside the window. */
export function cursorFor(edge: ResizeDirection | null): string {
  return edge ? CURSORS[edge] : "default";
}
