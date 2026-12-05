import { describe, expect, it } from "vitest";
import {
  type Canvas2D,
  Compositor,
  DEFAULT_LED_STYLE,
  type DotPath,
  type Layer,
  LED_COLORS,
  type LedStyle,
  ledColor,
  ledGeometry,
} from "./compositor";
import { Framebuffer } from "./framebuffer";

const AMBER = LED_COLORS.amber;
const RED = [0xff, 0x00, 0x00] as const;
const RGB: LedStyle = { ...DEFAULT_LED_STYLE, color: "rgb" };

/** A path that records its shapes. */
class FakePath implements DotPath {
  shapes: string[] = [];
  arc(x: number, y: number, r: number) {
    this.shapes.push(`arc ${x},${y} r${r}`);
  }
  rect(x: number, y: number, w: number, h: number) {
    this.shapes.push(`rect ${x},${y} ${w}x${h}`);
  }
  moveTo() {}
}

interface Fill {
  color: string;
  shadow: string;
  blur: number;
  shapes: string[];
}

/** A context that records each fill and each layer drawn onto it. */
function fakeContext() {
  const fills: Fill[] = [];
  const images: unknown[] = [];
  const ctx = {
    fillStyle: "",
    shadowBlur: 0,
    shadowColor: "transparent",
    clearRect() {},
    save() {},
    restore() {
      ctx.shadowBlur = 0;
      ctx.shadowColor = "transparent";
    },
    drawImage(image: unknown) {
      images.push(image);
    },
    fill(path: FakePath) {
      fills.push({
        color: ctx.fillStyle,
        shadow: ctx.shadowColor,
        blur: ctx.shadowBlur,
        shapes: path.shapes,
      });
    },
  };
  return { ctx, fills, images };
}

/** A compositor whose layers record their fills, counting how many layers it made. */
function compositor() {
  const layers: { fills: Fill[] }[] = [];
  const c = new Compositor(
    (): Layer => {
      const { ctx, fills } = fakeContext();
      const layer = { image: { fills } as unknown as CanvasImageSource, ctx: ctx as never };
      layers.push({ fills });
      return layer;
    },
    () => new FakePath(),
  );
  const draw = (fb: Framebuffer, w: number, h: number, style: LedStyle = DEFAULT_LED_STYLE) => {
    const { ctx, fills, images } = fakeContext();
    c.draw(ctx as unknown as Canvas2D, fb, style, w, h);
    return { fills, images };
  };
  return { draw, layers };
}

describe("ledGeometry", () => {
  it("uses a square pitch and centres the grid", () => {
    // 10 x 2 LEDs in 120 x 20: the height limits the pitch to 10, leaving 10 px each side.
    expect(ledGeometry(10, 2, 120, 20)).toEqual({ pitch: 10, left: 10, top: 0 });
    expect(ledGeometry(4, 4, 40, 60)).toEqual({ pitch: 10, left: 0, top: 10 });
  });

  it("is empty for an empty board or canvas", () => {
    expect(ledGeometry(0, 8, 100, 100).pitch).toBe(0);
    expect(ledGeometry(8, 8, 0, 100).pitch).toBe(0);
  });
});

describe("ledColor", () => {
  it("shows the board color at the LED's own level in single-color mode", () => {
    // A green pixel from a plugin is still amber on an amber board: meaning by shape, not hue.
    expect(ledColor(0, 255, 0, DEFAULT_LED_STYLE)).toBe(0xffb000);
    expect(ledColor(0, 128, 0, DEFAULT_LED_STYLE)).toBe(0x805800);
    expect(ledColor(255, 0, 0, { ...DEFAULT_LED_STYLE, color: LED_COLORS.green })).toBe(0x30ff60);
  });

  it("keeps the framebuffer color in RGB mode, scaled by brightness", () => {
    expect(ledColor(40, 210, 90, RGB)).toBe((40 << 16) | (210 << 8) | 90);
    expect(ledColor(255, 176, 0, { ...RGB, brightness: 0.5 })).toBe(0x805800);
    expect(ledColor(255, 255, 255, { ...RGB, brightness: 7 })).toBe(0xffffff); // clamped
  });
});

describe("Compositor", () => {
  it("draws the unlit grid once into a layer, in the board color at 8%, and reuses it", () => {
    const { draw, layers } = compositor();
    const fb = new Framebuffer(3, 2);
    const first = draw(fb, 30, 20);
    draw(fb, 30, 20);
    expect(layers).toHaveLength(1);
    expect(layers[0]?.fills[0]?.color).toBe("rgb(20 14 0)");
    expect(layers[0]?.fills[0]?.shapes).toHaveLength(6);
    expect(first.images).toHaveLength(1);
    // A new size or style redraws it.
    draw(fb, 60, 40);
    draw(fb, 60, 40, RGB);
    expect(layers).toHaveLength(3);
    expect(layers[2]?.fills[0]?.color).toBe("rgb(16 16 17)"); // neutral grey in RGB mode
  });

  it("fills lit LEDs once per color, with the glow as a shadow on the same fill", () => {
    const fb = new Framebuffer(4, 1);
    fb.set(0, 0, AMBER);
    fb.set(1, 0, AMBER);
    fb.set(2, 0, RED);
    const { fills } = compositor().draw(fb, 40, 10, RGB);
    expect(fills.map((f) => [f.color, f.shapes.length])).toEqual([
      ["rgb(255 176 0)", 2],
      ["rgb(255 0 0)", 1],
    ]);
    expect(fills[0]?.shadow).toBe("rgb(255 176 0 / 0.480)");
    expect(fills[0]?.blur).toBe(6);
  });

  it("turns the glow and the unlit grid off at 0", () => {
    const fb = new Framebuffer(2, 1);
    fb.set(0, 0, AMBER);
    const { draw, layers } = compositor();
    const { fills, images } = draw(fb, 20, 10, { ...DEFAULT_LED_STYLE, glow: 0, unlit: 0 });
    expect([fills[0]?.blur, fills[0]?.shadow]).toEqual([0, "transparent"]);
    expect([images.length, layers.length]).toEqual([0, 0]);
  });

  it("caps the glow radius so full-screen boards stay cheap", () => {
    const fb = new Framebuffer(1, 1);
    fb.set(0, 0, AMBER);
    expect(compositor().draw(fb, 200, 200).fills[0]?.blur).toBe(12);
  });

  it("places round dots on the pitch with the gap", () => {
    const fb = new Framebuffer(2, 1);
    fb.fillRect(0, 0, 2, 1, AMBER);
    const [lit] = compositor().draw(fb, 20, 10, { ...DEFAULT_LED_STYLE, unlit: 0 }).fills;
    // Pitch 10, gap 20%: dots 8 across (r 4), centred at 5 and 15.
    expect(lit?.shapes).toEqual(["arc 5,5 r4", "arc 15,5 r4"]);
  });

  it("draws squares when asked, and when dots get too small to be round", () => {
    const fb = new Framebuffer(1, 1);
    fb.set(0, 0, AMBER);
    const style = { ...DEFAULT_LED_STYLE, unlit: 0 };
    expect(compositor().draw(fb, 10, 10, { ...style, dot: "square" }).fills[0]?.shapes).toEqual([
      "rect 1,1 8x8",
    ]);
    expect(compositor().draw(fb, 2, 2, style).fills[0]?.shapes[0]).toMatch(/^rect/);
  });

  it("snaps dot origins to whole pixels on a fractional pitch", () => {
    const fb = new Framebuffer(3, 1);
    fb.fillRect(0, 0, 3, 1, AMBER);
    // Pitch 3.5: origins 0, 3.5, 7 round to 0, 4, 7; each square starts 0.35 in from its origin.
    const style: LedStyle = { ...DEFAULT_LED_STYLE, unlit: 0, dot: "square" };
    const [lit] = compositor().draw(fb, 10.5, 3.5, style).fills;
    const xs = lit?.shapes.map((s) => Number(s.split(" ")[1]?.split(",")[0])) ?? [];
    expect(xs).toHaveLength(3);
    for (const [i, want] of [0.35, 4.35, 7.35].entries()) expect(xs[i]).toBeCloseTo(want);
  });

  it("draws nothing on an empty canvas", () => {
    const { fills, images } = compositor().draw(new Framebuffer(4, 4), 0, 0);
    expect([fills, images]).toEqual([[], []]);
  });
});
