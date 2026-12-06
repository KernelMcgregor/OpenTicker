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
/** A single-color board with round dots: the shape tests below are worked out for it. */
const AMBER_STYLE: LedStyle = {
  color: AMBER,
  dot: "round",
  gap: 0.2,
  glow: 0,
  unlit: 0.08,
  brightness: 1,
};
const RGB: LedStyle = { ...AMBER_STYLE, color: "rgb" };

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
  shapes: string[];
}

interface Image {
  image: unknown;
  rect: number[];
  alpha: number;
  op: string;
  smooth: boolean;
}

/** A context that records each fill, each image drawn onto it, and each putImageData. */
function fakeContext() {
  const fills: Fill[] = [];
  const images: Image[] = [];
  const puts: Uint8ClampedArray[] = [];
  const ctx = {
    fillStyle: "",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    imageSmoothingEnabled: false,
    clearRect() {},
    save() {},
    restore() {
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.imageSmoothingEnabled = false;
    },
    drawImage(image: unknown, ...rect: number[]) {
      images.push({
        image,
        rect,
        alpha: ctx.globalAlpha,
        op: ctx.globalCompositeOperation,
        smooth: ctx.imageSmoothingEnabled,
      });
    },
    fill(path: FakePath) {
      fills.push({ color: ctx.fillStyle, shapes: path.shapes });
    },
    createImageData(w: number, h: number) {
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
    putImageData(img: { data: Uint8ClampedArray }) {
      puts.push(img.data);
    },
  };
  return { ctx, fills, images, puts };
}

/** A compositor whose layers record what's drawn into them. */
function compositor() {
  const layers: { size: number[]; fills: Fill[]; puts: Uint8ClampedArray[] }[] = [];
  const c = new Compositor(
    (w, h): Layer => {
      const { ctx, fills, puts } = fakeContext();
      const record = { size: [w, h], fills, puts };
      layers.push(record);
      return { image: record as unknown as CanvasImageSource, ctx: ctx as never };
    },
    () => new FakePath(),
  );
  const draw = (fb: Framebuffer, w: number, h: number, style: LedStyle = AMBER_STYLE) => {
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
    expect(ledColor(0, 255, 0, AMBER_STYLE)).toBe(0xffb000);
    expect(ledColor(0, 128, 0, AMBER_STYLE)).toBe(0x805800);
    expect(ledColor(255, 0, 0, { ...AMBER_STYLE, color: LED_COLORS.green })).toBe(0x30ff60);
  });

  it("keeps the framebuffer color in RGB mode, scaled by brightness", () => {
    expect(ledColor(40, 210, 90, RGB)).toBe((40 << 16) | (210 << 8) | 90);
    expect(ledColor(255, 176, 0, { ...RGB, brightness: 0.5 })).toBe(0x805800);
    expect(ledColor(255, 255, 255, { ...RGB, brightness: 7 })).toBe(0xffffff); // clamped
  });
});

describe("Compositor", () => {
  const unlitLayers = (layers: { size: number[]; fills: Fill[] }[]) =>
    layers.filter((l) => l.fills.length > 0);

  it("draws the unlit grid once into a layer, in the board color at 8%, and reuses it", () => {
    const { draw, layers } = compositor();
    const fb = new Framebuffer(3, 2);
    const first = draw(fb, 30, 20);
    draw(fb, 30, 20);
    expect(unlitLayers(layers)).toHaveLength(1);
    expect(unlitLayers(layers)[0]?.fills[0]?.color).toBe("rgb(20, 14, 0)");
    expect(unlitLayers(layers)[0]?.fills[0]?.shapes).toHaveLength(6);
    expect(first.images).toHaveLength(1); // the unlit layer; nothing lit, so no glow
    // A new size or style redraws it.
    draw(fb, 60, 40);
    draw(fb, 60, 40, RGB);
    expect(unlitLayers(layers)).toHaveLength(3);
    expect(unlitLayers(layers)[2]?.fills[0]?.color).toBe("rgb(20, 20, 20)"); // neutral in RGB mode
  });

  it("fills lit LEDs once per color, on top of the glow", () => {
    const fb = new Framebuffer(4, 1);
    fb.set(0, 0, AMBER);
    fb.set(1, 0, AMBER);
    fb.set(2, 0, RED);
    const { fills } = compositor().draw(fb, 40, 10, RGB);
    expect(fills.map((f) => [f.color, f.shapes.length])).toEqual([
      ["rgb(255, 176, 0)", 2],
      ["rgb(255, 0, 0)", 1],
    ]);
  });

  it("glows by drawing one pixel per lit LED, smoothed and stretched under the dots", () => {
    const fb = new Framebuffer(4, 1);
    fb.set(1, 0, AMBER);
    const { draw, layers } = compositor();
    const { images } = draw(fb, 40, 10, { ...RGB, unlit: 0, glow: 0.6 });
    const glowLayer = layers.find((l) => l.size.join() === "4,1");
    // The lit LED's color at its pixel; the others stay dark and transparent.
    expect(Array.from(glowLayer?.puts[0]?.slice(4, 8) ?? [])).toEqual([255, 176, 0, 255]);
    expect(Array.from(glowLayer?.puts[0]?.slice(0, 4) ?? [])).toEqual([0, 0, 0, 0]);
    // Drawn smoothed, additive, at the glow strength, half a cell past the grid each way.
    expect(images).toEqual([
      { image: glowLayer, rect: [-5, -5, 50, 20], alpha: 0.6, op: "lighter", smooth: true },
    ]);
  });

  it("glows in the board color in single-color mode", () => {
    const fb = new Framebuffer(1, 1);
    fb.set(0, 0, RED);
    const { layers } = (() => {
      const c = compositor();
      c.draw(fb, 10, 10, { ...AMBER_STYLE, unlit: 0, glow: 0.6 });
      return c;
    })();
    expect(Array.from(layers[0]?.puts[0] ?? [])).toEqual([255, 176, 0, 255]);
  });

  it("is flat by default (ADR 0013), and turns the glow and the unlit grid off at 0", () => {
    const flat = new Framebuffer(1, 1);
    flat.set(0, 0, AMBER);
    expect(compositor().draw(flat, 10, 10, { ...AMBER_STYLE, unlit: 0 }).images).toEqual([]);
    const fb = new Framebuffer(2, 1);
    fb.set(0, 0, AMBER);
    const { draw, layers } = compositor();
    const { images } = draw(fb, 20, 10, { ...AMBER_STYLE, glow: 0, unlit: 0 });
    expect([images.length, layers.length]).toEqual([0, 0]);
  });

  it("places round dots on the pitch with the gap", () => {
    const fb = new Framebuffer(2, 1);
    fb.fillRect(0, 0, 2, 1, AMBER);
    const [lit] = compositor().draw(fb, 20, 10, { ...AMBER_STYLE, unlit: 0 }).fills;
    // Pitch 10, gap 20%: dots 8 across (r 4), centred at 5 and 15.
    expect(lit?.shapes).toEqual(["arc 5,5 r4", "arc 15,5 r4"]);
  });

  it("draws squares when asked, and when dots get too small to be round", () => {
    const fb = new Framebuffer(1, 1);
    fb.set(0, 0, AMBER);
    const style = { ...AMBER_STYLE, unlit: 0 };
    expect(compositor().draw(fb, 10, 10, { ...style, dot: "square" }).fills[0]?.shapes).toEqual([
      "rect 1,1 8x8",
    ]);
    expect(compositor().draw(fb, 2, 2, style).fills[0]?.shapes[0]).toMatch(/^rect/);
  });

  it("snaps dot origins to whole pixels on a fractional pitch", () => {
    const fb = new Framebuffer(3, 1);
    fb.fillRect(0, 0, 3, 1, AMBER);
    // Pitch 3.5: origins 0, 3.5, 7 round to 0, 4, 7; each square starts 0.35 in from its origin.
    const style: LedStyle = { ...AMBER_STYLE, unlit: 0, dot: "square" };
    const [lit] = compositor().draw(fb, 10.5, 3.5, style).fills;
    const xs = lit?.shapes.map((s) => Number(s.split(" ")[1]?.split(",")[0])) ?? [];
    expect(xs).toHaveLength(3);
    for (const [i, want] of [0.35, 4.35, 7.35].entries()) expect(xs[i]).toBeCloseTo(want);
  });

  it("defaults to the full-color board's square dots, 22% gap, unlit at 5% (ADR 0017)", () => {
    expect(DEFAULT_LED_STYLE).toEqual({
      color: "rgb",
      dot: "square",
      gap: 0.22,
      glow: 0,
      unlit: 0.05,
      brightness: 1,
    });
    const fb = new Framebuffer(2, 1);
    fb.set(0, 0, RED);
    const { draw, layers } = compositor();
    const { fills } = draw(fb, 100, 50, DEFAULT_LED_STYLE);
    // Pitch 50, gap 22%: squares 39 across, 5.5 in from each origin.
    expect(fills.map((f) => [f.color, f.shapes])).toEqual([
      ["rgb(255, 0, 0)", ["rect 5.5,5.5 39x39"]],
    ]);
    // The reference boards' unlit dots (docs/design-refs/board): about (13, 13, 13).
    expect(unlitLayers(layers)[0]?.fills[0]?.color).toBe("rgb(13, 13, 13)");
  });

  it("draws nothing on an empty canvas", () => {
    const { fills, images } = compositor().draw(new Framebuffer(4, 4), 0, 0);
    expect([fills, images]).toEqual([[], []]);
  });
});
