import { describe, expect, it } from "vitest";
import { cursorFor, resizeEdgeAt } from "./resize-edge";

const W = 960;
const H = 64;

describe("resizeEdgeAt", () => {
  it("returns null inside the window, so a press there drags", () => {
    expect(resizeEdgeAt(480, 32, W, H)).toBeNull();
    expect(resizeEdgeAt(6, 6, W, H)).toBeNull();
  });

  it("finds each edge within the 6 px border", () => {
    expect(resizeEdgeAt(0, 32, W, H)).toBe("West");
    expect(resizeEdgeAt(5, 32, W, H)).toBe("West");
    expect(resizeEdgeAt(W - 1, 32, W, H)).toBe("East");
    expect(resizeEdgeAt(480, 0, W, H)).toBe("North");
    expect(resizeEdgeAt(480, H - 6, W, H)).toBe("South");
  });

  it("prefers corners where two edges meet", () => {
    expect(resizeEdgeAt(0, 0, W, H)).toBe("NorthWest");
    expect(resizeEdgeAt(W - 1, 0, W, H)).toBe("NorthEast");
    expect(resizeEdgeAt(0, H - 1, W, H)).toBe("SouthWest");
    expect(resizeEdgeAt(W - 1, H - 1, W, H)).toBe("SouthEast");
  });

  it("keeps at least half of a tiny window draggable", () => {
    // 120 x 24 is the minimum size (spec 1.1.1): a 6 px border leaves rows 6..17 for dragging.
    expect(resizeEdgeAt(60, 12, 120, 24)).toBeNull();
    // At 16 px tall the border shrinks to 4 px.
    expect(resizeEdgeAt(60, 4, 120, 16)).toBeNull();
    expect(resizeEdgeAt(60, 3, 120, 16)).toBe("North");
  });

  it("finds the short sides of the smallest window", () => {
    expect(resizeEdgeAt(0, 12, 120, 24)).toBe("West");
    expect(resizeEdgeAt(119, 12, 120, 24)).toBe("East");
  });
});

describe("cursorFor", () => {
  it("matches the resize direction", () => {
    expect(cursorFor("East")).toBe("ew-resize");
    expect(cursorFor("NorthWest")).toBe("nwse-resize");
    expect(cursorFor(null)).toBe("default");
  });
});
