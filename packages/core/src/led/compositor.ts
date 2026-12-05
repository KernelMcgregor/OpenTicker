import type { Framebuffer, Rgb } from "./framebuffer";

/** The single-color palettes in settings (docs/spec.md 3.1.3; docs/design.md). */
export const LED_COLORS = {
  amber: [0xff, 0xb0, 0x00],
  red: [0xff, 0x30, 0x20],
  green: [0x30, 0xff, 0x60],
  white: [0xf0, 0xf0, 0xf5],
} as const satisfies Record<string, Rgb>;

/** Unlit LEDs in full-RGB mode: a neutral grey, so no hue is implied. */
const RGB_OFF: Rgb = [200, 200, 210];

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

/** design.md defaults: amber, round dots, 20% gap, subtle glow, unlit at 8%. */
export const DEFAULT_LED_STYLE: LedStyle = {
  color: LED_COLORS.amber,
  dot: "round",
  gap: 0.2,
  glow: 0.6,
  unlit: 0.08,
  brightness: 1,
};

/** The parts of a canvas 2D context the compositor uses. */
export type Canvas2D = Pick<
  CanvasRenderingContext2D,
  | "fillStyle"
  | "shadowBlur"
  | "shadowColor"
  | "clearRect"
  | "fill"
  | "drawImage"
  | "save"
  | "restore"
>;

/** The parts of a `Path2D` the compositor uses. */
export type DotPath = Pick<Path2D, "arc" | "rect" | "moveTo">;

/** An offscreen layer the compositor draws the unlit grid into once, then reuses. */
export interface Layer {
  readonly image: CanvasImageSource;
  readonly ctx: Pick<CanvasRenderingContext2D, "fillStyle" | "clearRect" | "fill">;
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

function css(r: number, g: number, b: number, alpha = 1): string {
  const rgb = `${Math.round(r)} ${Math.round(g)} ${Math.round(b)}`;
  return alpha >= 1 ? `rgb(${rgb})` : `rgb(${rgb} / ${alpha.toFixed(3)})`;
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
 * size or style changes; each frame then draws that layer plus one fill per lit color, with the
 * glow as a canvas shadow on the same fill (works in every webview, unlike `ctx.filter`).
 */
export class Compositor {
  private unlitKey = "";
  private layer: Layer | undefined;

  constructor(
    /** Makes an offscreen layer `width` x `height` (an OffscreenCanvas in the app). */
    private readonly makeLayer: (width: number, height: number) => Layer,
    private readonly makePath: () => DotPath = () => new Path2D(),
  ) {}

  /** Draws `fb` onto `ctx`, a canvas `width` x `height` device pixels, cleared to transparent. */
  draw(ctx: Canvas2D, fb: Framebuffer, style: LedStyle, width: number, height: number): void {
    ctx.clearRect(0, 0, width, height);
    const { pitch, left, top } = ledGeometry(fb.cols, fb.rows, width, height);
    if (pitch <= 0) return;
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

    // The unlit grid: drawn once per size and style, then reused every frame.
    const unlit = clamp01(style.unlit);
    if (unlit > 0) {
      const off = style.color === "rgb" ? RGB_OFF : style.color;
      const key = [fb.cols, fb.rows, width, height, round, size, unlit, off.join()].join("|");
      if (key !== this.unlitKey || !this.layer) {
        this.layer = this.makeLayer(width, height);
        const all = this.makePath();
        for (let row = 0; row < fb.rows; row++)
          for (let col = 0; col < fb.cols; col++) dot(all, col, row);
        this.layer.ctx.clearRect(0, 0, width, height);
        this.layer.ctx.fillStyle = css(off[0] * unlit, off[1] * unlit, off[2] * unlit);
        this.layer.ctx.fill(all as Path2D);
        this.unlitKey = key;
      }
      ctx.drawImage(this.layer.image, 0, 0);
    }

    // Lit LEDs, one path per color (keyed by number: no strings in the per-LED loop).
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
      }
    }
    const glow = clamp01(style.glow);
    ctx.save();
    // Glow: a soft shadow in each dot's own color, capped so full-screen boards stay cheap.
    ctx.shadowBlur = glow > 0 ? Math.min(Math.max(1, pitch * 0.6), 12) : 0;
    for (const [color, path] of lit) {
      const r = (color >> 16) & 0xff;
      const g = (color >> 8) & 0xff;
      const b = color & 0xff;
      ctx.fillStyle = css(r, g, b);
      ctx.shadowColor = glow > 0 ? css(r, g, b, glow * 0.8) : "transparent";
      ctx.fill(path as Path2D);
    }
    ctx.restore();
  }
}
