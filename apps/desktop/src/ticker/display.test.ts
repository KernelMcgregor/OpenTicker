import { LED_COLORS } from "@openticker/core";
import type { DisplayConfig, LedConfig } from "@openticker/core/types";
import { describe, expect, it } from "vitest";
import { fontFor, ledRows, ledStyle, unsupported } from "./display";

const led: LedConfig = {
  color: "amber",
  dot: "round",
  gap: 0.2,
  glow: 0,
  unlit: 0.08,
  brightness: 1,
};

const display: DisplayConfig = { style: "led", mode: "scroll", speed: 32, ledRows: 32, led };

describe("display settings", () => {
  it("map each named color to its palette and rgb to full color", () => {
    for (const color of ["amber", "red", "green", "white"] as const) {
      expect(ledStyle({ ...led, color }).color).toEqual(LED_COLORS[color]);
    }
    expect(ledStyle({ ...led, color: "rgb" }).color).toBe("rgb");
  });

  it("carry the dot, gap, glow, unlit and brightness through", () => {
    expect(
      ledStyle({ ...led, dot: "square", gap: 0.3, glow: 0.5, unlit: 0.1, brightness: 0.7 }),
    ).toEqual({
      color: LED_COLORS.amber,
      dot: "square",
      gap: 0.3,
      glow: 0.5,
      unlit: 0.1,
      brightness: 0.7,
    });
  });

  it("accept only the board heights the renderer draws", () => {
    expect([8, 16, 32, 64].map(ledRows)).toEqual([8, 16, 32, 64]);
    expect([0, 12, 24, 128].map(ledRows)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("pick the tallest font that fits", () => {
    expect(fontFor(8)).toBe("5x7");
    expect(fontFor(16)).toBe("9x15");
    expect(fontFor(32)).toBe("9x15");
    expect(fontFor(64)).toBe("9x15");
  });

  it("report what isn't drawn yet", () => {
    expect(unsupported(display)).toEqual([]);
    expect(unsupported({ ...display, style: "clean", mode: "paged" })).toHaveLength(2);
  });
});
