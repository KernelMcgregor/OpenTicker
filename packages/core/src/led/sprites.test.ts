import { describe, expect, it } from "vitest";
import type { Icon } from "../generated/Icon";
import { Framebuffer } from "./framebuffer";
import {
  ARROWS,
  diamond,
  drawSprite,
  POSSESSION,
  type Sprite,
  sprite,
  WEATHER,
  weatherIcon,
} from "./sprites";

const AMBER = [0xff, 0xb0, 0x00] as const;

/** The board as text: `#` lit, `.` dark. */
function ascii(fb: Framebuffer): string {
  const lines = [];
  for (let y = 0; y < fb.rows; y++) {
    let line = "";
    for (let x = 0; x < fb.cols; x++) line += fb.isLit(x, y) ? "#" : ".";
    lines.push(line);
  }
  return `\n${lines.join("\n")}\n`;
}

describe("sprite", () => {
  it("parses rows into a size and lit pixels", () => {
    const s = sprite(["#.", ".Y"]);
    expect([s.width, s.height]).toEqual([2, 2]);
  });

  it("rejects ragged or empty rows", () => {
    expect(() => sprite(["##", "#"])).toThrow(/rectangular/);
    expect(() => sprite([])).toThrow(/empty/);
  });

  it("rejects characters that aren't in the palette", () => {
    expect(() => sprite(["#Q"])).toThrow(/palette/);
  });
});

describe("drawSprite", () => {
  it("draws everything in the board color in single-color mode", () => {
    const fb = new Framebuffer(2, 1);
    drawSprite(fb, 0, 0, sprite(["YB"]), { color: AMBER });
    expect([fb.get(0, 0), fb.get(1, 0)]).toEqual([AMBER, AMBER]);
  });

  it("uses the palette in RGB mode, and the board color for #", () => {
    const fb = new Framebuffer(3, 1);
    drawSprite(fb, 0, 0, sprite(["Y#."]), { boardColor: AMBER });
    expect(fb.get(0, 0)).not.toEqual(AMBER);
    expect(fb.get(1, 0)).toEqual(AMBER);
    expect(fb.isLit(2, 0)).toBe(false);
  });

  it("clips at the edges and snaps to whole LEDs", () => {
    const fb = new Framebuffer(4, 4);
    drawSprite(fb, -1.5, 2.9, sprite(["##", "##"]), { color: AMBER });
    // Snaps to (-2, 2), so both columns land off the left edge.
    expect(fb.data.every((v) => v === 0)).toBe(true);
    drawSprite(fb, 3, 3, sprite(["##", "##"]), { color: AMBER });
    expect(ascii(fb)).toBe("\n....\n....\n....\n...#\n");
  });
});

describe("the sprite set", () => {
  it("has a sprite for every Icon in the item model, and nothing else, at 8x8", () => {
    // A Record over the generated union: adding an Icon in Rust fails to compile here until it's
    // listed (and WEATHER's `satisfies` fails until it has a sprite).
    const icons: Record<Exclude<Icon, "unknown">, true> = {
      sun: true,
      moon: true,
      cloud: true,
      "partly-cloudy": true,
      rain: true,
      snow: true,
      storm: true,
      fog: true,
    };
    expect(Object.keys(WEATHER).sort()).toEqual(Object.keys(icons).sort());
    expect(weatherIcon("unknown")).toBeUndefined();
    for (const icon of Object.values(WEATHER)) expect([icon.width, icon.height]).toEqual([8, 8]);
  });

  const cases: [string, Sprite][] = [
    ...Object.entries(WEATHER).map(([name, s]): [string, Sprite] => [`weather ${name}`, s]),
    ["arrow up", ARROWS.up],
    ["arrow down", ARROWS.down],
    ["possession", POSSESSION],
  ];
  it.each(cases)("draws %s pixel for pixel", (_, s) => {
    const fb = new Framebuffer(s.width, s.height);
    drawSprite(fb, 0, 0, s, { color: AMBER });
    expect(ascii(fb)).toMatchSnapshot();
  });

  it("looks weather icons up safely by an untrusted name", () => {
    expect(weatherIcon("rain")).toBe(WEATHER.rain);
    for (const name of ["nope", "constructor", "toString", "__proto__", ""]) {
      expect(weatherIcon(name), name).toBeUndefined();
    }
  });

  it("lights exactly the occupied bases on the diamond", () => {
    const lit = (bases: [boolean, boolean, boolean]) => {
      const s = diamond(bases);
      const fb = new Framebuffer(s.width, s.height);
      drawSprite(fb, 0, 0, s, { color: AMBER });
      return ascii(fb);
    };
    expect(lit([false, false, false])).toMatchSnapshot("empty");
    expect(lit([true, false, true])).toMatchSnapshot("first and third");
    expect(lit([true, true, true])).toMatchSnapshot("loaded");
    // Each base lights more LEDs than the empty diamond, and differently.
    const empty = lit([false, false, false]);
    const first = lit([true, false, false]);
    const second = lit([false, true, false]);
    expect(new Set([empty, first, second]).size).toBe(3);
  });
});
