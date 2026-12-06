/** An RGB color, 0-255 per channel. */
export type Rgb = readonly [r: number, g: number, b: number];

/** LED rows the board can have (docs/spec.md, section 3.1.1). */
export type LedRows = 8 | 16 | 32 | 64;

const DARK: Rgb = [0, 0, 0];

/** A channel value as the framebuffer stores it: rounded and clamped to 0-255. */
function channel(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)));
}

/**
 * The virtual LED board: one RGB value per LED, `cols` x `rows`. Everything in the LED style is
 * drawn here on whole LEDs (ADR 0003), then the compositor turns it into dots.
 *
 * Writes off the grid are ignored, and fractional coordinates snap down to the LED they fall in.
 * Drawing loops call `set` per LED, so it doesn't allocate.
 */
export class Framebuffer {
  /**
   * `cols * rows * 3` bytes, row by row, RGB per LED. The compositor reads it directly; code that
   * writes it directly must call {@link markChanged}.
   */
  readonly data: Uint8ClampedArray;
  private changes = 0;

  constructor(
    readonly cols: number,
    readonly rows: number,
  ) {
    this.data = new Uint8ClampedArray(cols * rows * 3);
  }

  /**
   * A board filling a window `widthPx` x `heightPx`: `rows` LEDs tall, and as many whole LED
   * columns as fit at that pitch (at least one, even for an empty or minimized window).
   */
  static forWindow(widthPx: number, heightPx: number, rows: LedRows): Framebuffer {
    const pitch = heightPx / rows;
    const cols = Math.floor(widthPx / pitch);
    return new Framebuffer(Number.isFinite(cols) && cols > 1 ? cols : 1, rows);
  }

  /** Goes up on every change, so the frame loop can skip frames where nothing changed. */
  get version(): number {
    return this.changes;
  }

  /** Records a change made by writing {@link data} directly. */
  markChanged(): void {
    this.changes++;
  }

  /** Offset of LED (`x`, `y`) in `data`, or -1 if it's off the grid (or not a number). */
  private offset(x: number, y: number): number {
    const col = Math.floor(x);
    const row = Math.floor(y);
    if (!(col >= 0 && col < this.cols && row >= 0 && row < this.rows)) return -1;
    return (row * this.cols + col) * 3;
  }

  /** The color of LED (`x`, `y`), or `undefined` off the grid. For tests and tools; it allocates. */
  get(x: number, y: number): Rgb | undefined {
    const i = this.offset(x, y);
    if (i < 0) return undefined;
    return [this.data[i] ?? 0, this.data[i + 1] ?? 0, this.data[i + 2] ?? 0];
  }

  /** Whether LED (`x`, `y`) is on (any channel above zero). */
  isLit(x: number, y: number): boolean {
    const i = this.offset(x, y);
    return i >= 0 && (this.data[i] !== 0 || this.data[i + 1] !== 0 || this.data[i + 2] !== 0);
  }

  /** Lights LED (`x`, `y`) in `color`. */
  set(x: number, y: number, color: Rgb): void {
    const i = this.offset(x, y);
    if (i < 0) return;
    if (this.write(i, channel(color[0]), channel(color[1]), channel(color[2]))) this.changes++;
  }

  /** Lights a `w` x `h` block from (`x`, `y`), clipped to the grid. Sizes snap down like coordinates. */
  fillRect(x: number, y: number, w: number, h: number, color: Rgb): void {
    const left = Math.floor(x);
    const top = Math.floor(y);
    const x0 = Math.max(0, left);
    const y0 = Math.max(0, top);
    const x1 = Math.min(this.cols, left + Math.floor(w));
    const y1 = Math.min(this.rows, top + Math.floor(h));
    const [r, g, b] = [channel(color[0]), channel(color[1]), channel(color[2])];
    let changed = false;
    for (let row = y0; row < y1; row++) {
      for (let col = x0; col < x1; col++) {
        changed = this.write((row * this.cols + col) * 3, r, g, b) || changed;
      }
    }
    if (changed) this.changes++;
  }

  /** Sets every LED to `color` (dark by default). */
  clear(color: Rgb = DARK): void {
    this.fillRect(0, 0, this.cols, this.rows, color);
  }

  /** Writes one LED's channels at offset `i`; true if that changed anything. */
  private write(i: number, r: number, g: number, b: number): boolean {
    const d = this.data;
    if (d[i] === r && d[i + 1] === g && d[i + 2] === b) return false;
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
    return true;
  }
}
