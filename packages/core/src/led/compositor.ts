import type { Framebuffer, Rgb } from "./framebuffer";

/** The single-color palettes in settings (docs/spec.md 3.1.3; docs/design.md). */
export const LED_COLORS = {
  amber: [0xff, 0xb0, 0x00],
  red: [0xff, 0x30, 0x20],
  green: [0x30, 0xff, 0x60],
  white: [0xf0, 0xf0, 0xf5],
} as const satisfies Record<string, Rgb>;

/**
 * Unlit LEDs in full-RGB mode: neutral white, so no hue is implied. At the default 5% that's
 * `(13, 13, 13)`, the unlit dots of the reference boards (docs/design-refs/board).
 */
const RGB_OFF: Rgb = [255, 255, 255];

/** How the LEDs look (docs/design.md; the spec config's `display.led`). */
export interface LedStyle {
  /**
   * Single-color mode: every lit LED shows this color at its own brightness, so meaning comes
   * from shape, never hue. `"rgb"`: LEDs show the framebuffer's colors.
   */
  readonly color: Rgb | "rgb";
  /** Dot shape. */
  readonly dot: "round" | "square";
  /** Gap between dots, as a fraction of the pitch (0.2 = 20%). */
  readonly gap: number;
  /** Glow strength, 0 to 1. 0 turns the glow off. */
  readonly glow: number;
  /** Brightness of unlit LEDs, 0 to 1, so the board reads as hardware even when empty. */
  readonly unlit: number;
  /** Overall brightness of lit LEDs, 0 to 1. */
  readonly brightness: number;
}

/**
 * design.md defaults (ADR 0017): full RGB, flat square dots (no glow, ADR 0013), 22% gap, unlit
 * at 5%. Keep in step with `LedConfig::default` in src-tauri/src/model/config.rs.
 */
export const DEFAULT_LED_STYLE: LedStyle = {
  color: "rgb",
  dot: "square",
  gap: 0.22,
  glow: 0,
  unlit: 0.05,
  brightness: 1,
};

/** The parts of a canvas 2D context the compositor uses. */
export type Canvas2D = Pick<
  CanvasRenderingContext2D,
  | "fillStyle"
  | "globalAlpha"
  | "globalCompositeOperation"
  | "imageSmoothingEnabled"
  | "clearRect"
  | "fill"
  | "drawImage"
  | "save"
  | "restore"
>;

/** The parts of a `Path2D` the compositor uses. */
export type DotPath = Pick<Path2D, "arc" | "rect" | "moveTo">;

/** An offscreen layer: the unlit grid (drawn once, reused) and the glow (one pixel per LED). */
export interface Layer {
  readonly image: CanvasImageSource;
  readonly ctx: Pick<
    CanvasRenderingContext2D,
    "fillStyle" | "clearRect" | "fill" | "createImageData" | "putImageData"
  >;
}

/** Where the grid sits in a canvas: the LED pitch and the top-left of the (centred) grid. */
export interface LedGeometry {
  readonly pitch: number;
  readonly left: number;
  readonly top: number;
}

/** Fits `cols` x `rows` LEDs into `width` x `height` pixels, square pitch, centred. */
export function ledGeometry(
  cols: number,
  rows: number,
  width: number,
  height: number,
): LedGeometry {
  if (cols <= 0 || rows <= 0 || width <= 0 || height <= 0) return { pitch: 0, left: 0, top: 0 };
  const pitch = Math.min(width / cols, height / rows);
  return { pitch, left: (width - pitch * cols) / 2, top: (height - pitch * rows) / 2 };
}

const clamp01 = (n: number) => Math.min(Math.max(n, 0), 1);

/** A CSS color in the comma syntax every canvas parses. */
function css(r: number, g: number, b: number): string {
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}

/** What a framebuffer LED shows under `style`, as a packed 0xRRGGBB number. */
export function ledColor(r: number, g: number, b: number, style: LedStyle): number {
  const k = clamp01(style.brightness);
  let out: readonly [number, number, number] = [r, g, b];
  if (style.color !== "rgb") {
    const level = Math.max(r, g, b) / 255;
    out = [style.color[0] * level, style.color[1] * level, style.color[2] * level];
  }
  return (Math.round(out[0] * k) << 16) | (Math.round(out[1] * k) << 8) | Math.round(out[2] * k);
}

/**
 * Draws framebuffers as LEDs. Keeps the unlit grid in an offscreen layer, redrawn only when the
 * size or style changes. Each frame draws that layer, then the glow, then one fill per lit color.
 *
 * The glow is the lit LEDs as one pixel each in a tiny layer, drawn under the dots scaled up to the
 * board with image smoothing, so each LED's light spreads softly into its neighbours. It uses only
 * putImageData and drawImage, which every webview draws the same (canvas `filter` and shadows
 * didn't show in macOS's WKWebView).
 */
export class Compositor {
  private unlitKey = "";
  private layer: Layer | undefined;
  private glowLayer: Layer | undefined;
  private glowPixels: ImageData | undefined;
  private glowSize = "";

  constructor(
    /** Makes an offscreen layer `width` x `height` (an OffscreenCanvas in the app). */
    private readonly makeLayer: (width: number, height: number) => Layer,
    private readonly makePath: () => DotPath = () => new Path2D(),
  ) {}

  /** Dot geometry for a style at a pitch, and a function that adds LED (col, row)'s dot to a path. */
  private dots(pitch: number, left: number, top: number, style: LedStyle) {
    const size = pitch * (1 - Math.min(Math.max(style.gap, 0), 0.9));
    // Below 2 device pixels a circle is a smudge; a square reads better.
    const round = style.dot === "round" && size >= 2;
    const half = pitch / 2;
    const dot = (path: DotPath, col: number, row: number) => {
      // Origins snap to whole pixels the same way for every dot, so a fractional pitch never smears.
      const cx = Math.round(left + col * pitch) + half;
      const cy = Math.round(top + row * pitch) + half;
      if (round) {
        path.moveTo(cx + size / 2, cy);
        path.arc(cx, cy, size / 2, 0, Math.PI * 2);
      } else {
        path.rect(cx - size / 2, cy - size / 2, size, size);
      }
    };
    return { size, round, dot };
  }

  /** Draws the unlit grid for `cols` x `rows` from its cached layer, re-rendering it on a change. */
  private drawUnlit(
    ctx: Canvas2D,
    cols: number,
    rows: number,
    width: number,
    height: number,
    style: LedStyle,
  ): void {
    const unlit = clamp01(style.unlit);
    if (unlit <= 0) return;
    const { pitch, left, top } = ledGeometry(cols, rows, width, height);
    const { size, round, dot } = this.dots(pitch, left, top, style);
    const off = style.color === "rgb" ? RGB_OFF : style.color;
    const key = [cols, rows, width, height, round, size, unlit, off.join()].join("|");
    if (key !== this.unlitKey || !this.layer) {
      this.layer = this.makeLayer(width, height);
      const all = this.makePath();
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) dot(all, col, row);
      }
      this.layer.ctx.clearRect(0, 0, width, height);
      this.layer.ctx.fillStyle = css(off[0] * unlit, off[1] * unlit, off[2] * unlit);
      this.layer.ctx.fill(all as Path2D);
      this.unlitKey = key;
    }
    ctx.drawImage(this.layer.image, 0, 0);
  }

  /**
   * Builds `fb`'s lit LEDs into one path per color (keyed by number: no strings in the per-LED
   * loop). `glowPixels`, if given, gets each lit LED's color as one pixel.
   */
  private litPaths(
    fb: Framebuffer,
    style: LedStyle,
    dot: (path: DotPath, col: number, row: number) => void,
    glowPixels?: ImageData,
  ): Map<number, DotPath> {
    const lit = new Map<number, DotPath>();
    const { data, cols, rows } = fb;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const i = (row * cols + col) * 3;
        const r = data[i] ?? 0;
        const g = data[i + 1] ?? 0;
        const b = data[i + 2] ?? 0;
        if (r === 0 && g === 0 && b === 0) continue;
        const color = ledColor(r, g, b, style);
        let path = lit.get(color);
        if (!path) {
          path = this.makePath();
          lit.set(color, path);
        }
        dot(path, col, row);
        if (glowPixels) {
          const o = (row * cols + col) * 4;
          glowPixels.data[o] = (color >> 16) & 0xff;
          glowPixels.data[o + 1] = (color >> 8) & 0xff;
          glowPixels.data[o + 2] = color & 0xff;
          glowPixels.data[o + 3] = 255;
        }
      }
    }
    return lit;
  }

  /** Fills paths built by {@link litPaths}, each in its color. */
  private fillPaths(
    target: Pick<CanvasRenderingContext2D, "fillStyle" | "fill">,
    paths: Map<number, DotPath>,
  ): void {
    for (const [color, path] of paths) {
      target.fillStyle = css((color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff);
      target.fill(path as Path2D);
    }
  }

  /** Draws `fb` onto `ctx`, a canvas `width` x `height` device pixels, cleared to transparent. */
  draw(ctx: Canvas2D, fb: Framebuffer, style: LedStyle, width: number, height: number): void {
    ctx.clearRect(0, 0, width, height);
    const { pitch, left, top } = ledGeometry(fb.cols, fb.rows, width, height);
    if (pitch <= 0) return;
    this.drawUnlit(ctx, fb.cols, fb.rows, width, height, style);
    const { dot } = this.dots(pitch, left, top, style);

    const glow = clamp01(style.glow);
    const { cols, rows } = fb;
    let glowPixels: ImageData | undefined;
    if (glow > 0) {
      if (!this.glowLayer || !this.glowPixels || this.glowSize !== `${cols}x${rows}`) {
        this.glowLayer = this.makeLayer(cols, rows);
        this.glowPixels = this.glowLayer.ctx.createImageData(cols, rows);
        this.glowSize = `${cols}x${rows}`;
      }
      glowPixels = this.glowPixels;
      glowPixels.data.fill(0);
    }
    const lit = this.litPaths(fb, style, dot, glowPixels);

    // The glow goes under the dots.
    if (glowPixels && this.glowLayer && lit.size > 0) {
      this.glowLayer.ctx.putImageData(glowPixels, 0, 0);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = glow;
      // Stretched half a cell past the grid each way, so light spills softly into neighbours.
      const spread = pitch / 2;
      ctx.drawImage(
        this.glowLayer.image,
        left - spread,
        top - spread,
        cols * pitch + 2 * spread,
        rows * pitch + 2 * spread,
      );
      ctx.restore();
    }
    this.fillPaths(ctx, lit);
  }
}
