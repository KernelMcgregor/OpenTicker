/** Backing-store size for a canvas shown at `cssWidth` x `cssHeight` on a display with `ratio`. */
export function canvasSize(
  cssWidth: number,
  cssHeight: number,
  ratio: number,
): { width: number; height: number } {
  const scale = ratio > 0 ? ratio : 1;
  return { width: Math.round(cssWidth * scale), height: Math.round(cssHeight * scale) };
}
