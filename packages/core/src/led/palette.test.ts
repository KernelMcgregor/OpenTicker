import { describe, expect, it } from "vitest";
import { COLORS, contrastRatio, LED_SAFE_MIN, ledSafe, parseHex, teamColor } from "./palette";

describe("COLORS", () => {
  it("are docs/design.md's color table", () => {
    const hex = Object.fromEntries(
      Object.entries(COLORS).map(([role, [r, g, b]]) => [
        role,
        `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0").toUpperCase()}`,
      ]),
    );
    expect(hex).toEqual({
      text: "#F0F0F5",
      price: "#00E6E6",
      up: "#28E65A",
      down: "#FF3C32",
      secondary: "#FFD600",
      muted: "#78788A",
      sourceTag: "#FF961E",
    });
  });
});

describe("ledSafe", () => {
  it("lifts dark brand colors until the brightest channel is at least 200, keeping the hue", () => {
    // Navy (Bears), maroon, forest green.
    expect(ledSafe([0x0b, 0x16, 0x2a])).toEqual([52, 104, 200]);
    expect(ledSafe([0x80, 0x00, 0x00])).toEqual([200, 0, 0]);
    expect(ledSafe([0x20, 0x50, 0x20])).toEqual([80, 200, 80]);
    for (const color of [
      [1, 2, 3],
      [10, 10, 10],
      [199, 50, 0],
    ] as const) {
      const lifted = ledSafe(color);
      expect(Math.max(...lifted)).toBeGreaterThanOrEqual(LED_SAFE_MIN);
      expect(lifted.every(Number.isInteger)).toBe(true);
    }
  });

  it("leaves bright colors and black alone", () => {
    expect(ledSafe([255, 60, 50])).toEqual([255, 60, 50]);
    expect(ledSafe([200, 0, 0])).toEqual([200, 0, 0]);
    expect(ledSafe([0, 0, 0])).toEqual([0, 0, 0]);
  });
});

describe("parseHex", () => {
  it("reads #rrggbb with or without the #", () => {
    expect(parseHex("#0B162A")).toEqual([0x0b, 0x16, 0x2a]);
    expect(parseHex("c83803")).toEqual([0xc8, 0x38, 0x03]);
  });

  it("rejects anything else from source data", () => {
    for (const text of [undefined, "", "#fff", "#12345g", "red", "#1234567", "rgb(1,2,3)"]) {
      expect(parseHex(text), String(text)).toBeUndefined();
    }
  });
});

describe("teamColor", () => {
  it("uses the primary color, lifted", () => {
    expect(teamColor("#0B162A", "#C83803")).toEqual([52, 104, 200]);
  });

  it("falls back to the alternate color when the primary is missing, black or invalid", () => {
    expect(teamColor(undefined, "#C83803")).toEqual([0xc8, 0x38, 0x03]);
    expect(teamColor("#000000", "#C83803")).toEqual([0xc8, 0x38, 0x03]);
    expect(teamColor("navy", "#C83803")).toEqual([0xc8, 0x38, 0x03]);
  });

  it("falls back to white when neither works", () => {
    expect(teamColor()).toEqual(COLORS.text);
    expect(teamColor("#000000", "#000000")).toEqual(COLORS.text);
  });
});

describe("contrastRatio", () => {
  it("is WCAG's ratio: 21 for black on white, 1 for a color on itself, either order", () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([200, 200, 205], [200, 200, 205])).toBe(1);
    expect(contrastRatio([255, 0, 0], [0, 0, 0])).toBeCloseTo(5.25, 2);
    expect(contrastRatio([0, 0, 0], [255, 0, 0])).toBeCloseTo(5.25, 2);
  });
});
