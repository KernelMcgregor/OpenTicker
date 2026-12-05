import type { BitmapFont } from "../led/bdf";
import { ledGeometry } from "../led/compositor";
import type { Framebuffer, Rgb } from "../led/framebuffer";
import { type DrawSpriteOptions, drawSprite, pixelColor, type Sprite } from "../led/sprites";
import { drawText, measureText } from "../led/text";

/**
 * Where the layout draws, in LED units. Both styles measure text with the LED font, so layout
 * makes the same cells in either, and switching style keeps content and position exactly
 * (docs/spec.md 3.3 and "The LED rendering pipeline").
 *
 * `x` and `y` may be fractional: the LED style floors them to whole LEDs, the clean style draws
 * at sub-pixel positions (spec 4.1).
 */
export interface Target {
  readonly cols: number;
  readonly rows: number;
  /** Height of a line of text in LED units (the LED font's height, in both styles). */
  readonly lineHeight: number;
  /** Width of `text` in LED units: the LED font's width, in both styles. */
  measureText(text: string): number;
  /** Draws `text` with its line's top at (`x`, `y`); returns its width in LED units. */
  drawText(x: number, y: number, text: string, color: Rgb): number;
  /** Draws a pixel sprite with its top-left at (`x`, `y`). */
  drawIcon(x: number, y: number, sprite: Sprite, options?: DrawSpriteOptions): void;
  clear(): void;
}

/** The LED style: draws into a framebuffer with a bitmap font; the compositor shows it. */
export class LedTarget implements Target {
  constructor(
    readonly fb: Framebuffer,
    readonly font: BitmapFont,
  ) {}

  get cols(): number {
    return this.fb.cols;
  }

  get rows(): number {
    return this.fb.rows;
  }

  get lineHeight(): number {
    return this.font.height;
  }

  measureText(text: string): number {
    return measureText(text, this.font);
  }

  drawText(x: number, y: number, text: string, color: Rgb): number {
    return drawText(this.fb, x, y, text, this.font, color);
  }

  drawIcon(x: number, y: number, sprite: Sprite, options?: DrawSpriteOptions): void {
    drawSprite(this.fb, x, y, sprite, options);
  }

  clear(): void {
    this.fb.clear();
  }
}

/** The parts of a canvas 2D context the clean style uses. */
export type CleanCanvas = Pick<
  CanvasRenderingContext2D,
  "font" | "fillStyle" | "textBaseline" | "fillText" | "measureText" | "fillRect" | "clearRect"
>;

/** System UI fonts on macOS, Windows and Linux (docs/design.md). */
export const CLEAN_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const isDigit = (char: string) => char >= "0" && char <= "9";

function css([r, g, b]: Rgb): string {
  return `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;
}

/**
 * The clean style: real text with `fillText` at full resolution, in the same cells as the LED
 * style. Each piece of text is measured with the LED font (so layout is identical), drawn
 * left-aligned in its cell and compressed only if the system font would overflow it. Digits sit in
 * fixed-width cells so scores and prices never jitter, whatever the font.
 */
export class CleanTarget implements Target {
  private readonly pitch: number;
  private readonly left: number;
  private readonly top: number;
  private readonly digitWidth: number;
  /** Where each digit sits in its cell, worked out once. */
  private readonly digitInset = new Map<string, number>();

  /**
   * `width` x `height` is the canvas's backing size in device pixels (CSS size times
   * devicePixelRatio), or text is blurry on high-DPI screens. `font` is the LED style's bitmap
   * font: it sets the cells and the text height.
   */
  constructor(
    private readonly ctx: CleanCanvas,
    readonly cols: number,
    readonly rows: number,
    private readonly width: number,
    private readonly height: number,
    private readonly font: BitmapFont,
    family: string = CLEAN_FONT,
  ) {
    ({
      pitch: this.pitch,
      left: this.left,
      top: this.top,
    } = ledGeometry(cols, rows, width, height));
    // The text fills about 80% of the LED font's height, leaving room for descenders.
    ctx.font = `600 ${Math.max(1, Math.round(font.height * this.pitch * 0.8))}px ${family}`;
    ctx.textBaseline = "middle";
    this.digitWidth = ctx.measureText("0").width;
    for (const digit of "0123456789") {
      this.digitInset.set(digit, (this.digitWidth - ctx.measureText(digit).width) / 2);
    }
  }

  get lineHeight(): number {
    return this.font.height;
  }

  measureText(text: string): number {
    return measureText(text, this.font);
  }

  drawText(x: number, y: number, text: string, color: Rgb): number {
    const cell = this.measureText(text);
    if (this.pitch <= 0 || text === "") return cell;
    const start = this.left + x * this.pitch;
    const cellPx = cell * this.pitch;
    // Skip text wholly off the canvas: a long headline scrolling past is mostly off it.
    if (start >= this.width || start + cellPx <= 0) return cell;
    const ctx = this.ctx;
    const pieces = runs(text).map((run) => ({
      run,
      digits: isDigit(run[0] ?? ""),
      px: isDigit(run[0] ?? "") ? run.length * this.digitWidth : ctx.measureText(run).width,
    }));
    const natural = pieces.reduce((sum, p) => sum + p.px, 0);
    // Squeeze only if the system font is wider than the LED cell (rare: it's usually narrower).
    const k = natural > cellPx ? cellPx / natural : 1;
    const middle = this.top + (y + this.font.height / 2) * this.pitch;
    ctx.fillStyle = css(color);
    let px = start;
    for (const { run, digits, px: w } of pieces) {
      if (digits) {
        for (const digit of run) {
          const inset = (this.digitInset.get(digit) ?? 0) * k;
          ctx.fillText(digit, px + inset, middle, (this.digitWidth - (2 * inset) / k) * k);
          px += this.digitWidth * k;
        }
      } else {
        ctx.fillText(run, px, middle, w * k);
        px += w * k;
      }
    }
    return cell;
  }

  drawIcon(x: number, y: number, sprite: Sprite, options?: DrawSpriteOptions): void {
    // Crisp scaled pixel art for now (vector icons: #131). Edges snap to whole pixels, so
    // neighbouring pixels never leave seams.
    const edge = (n: number, origin: number) => Math.round(origin + n * this.pitch);
    for (const p of sprite.pixels) {
      const x0 = edge(x + p.x, this.left);
      const y0 = edge(y + p.y, this.top);
      this.ctx.fillStyle = css(pixelColor(p.key, options));
      this.ctx.fillRect(
        x0,
        y0,
        edge(x + p.x + 1, this.left) - x0,
        edge(y + p.y + 1, this.top) - y0,
      );
    }
  }

  clear(): void {
    this.ctx.clearRect(0, 0, this.width, this.height);
  }
}

/** Splits text into runs of digits and runs of everything else. */
function runs(text: string): string[] {
  const out: string[] = [];
  for (const char of text) {
    const last = out.length - 1;
    const prev = out[last];
    if (prev !== undefined && isDigit(prev[0] ?? "") === isDigit(char)) out[last] = prev + char;
    else out.push(char);
  }
  return out;
}
