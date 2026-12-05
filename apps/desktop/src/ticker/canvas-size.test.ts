import { describe, expect, it } from "vitest";
import { canvasSize } from "./canvas-size";

describe("canvasSize", () => {
  it("scales the CSS size by the device pixel ratio", () => {
    expect(canvasSize(960, 64, 2)).toEqual({ width: 1920, height: 128 });
  });

  it("rounds fractional ratios to whole pixels", () => {
    expect(canvasSize(100, 25, 1.5)).toEqual({ width: 150, height: 38 });
  });

  it("falls back to 1 when the ratio is missing or invalid", () => {
    expect(canvasSize(960, 64, 0)).toEqual({ width: 960, height: 64 });
  });
});
