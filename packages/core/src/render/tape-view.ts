import { type Compositor, DEFAULT_LED_STYLE, type LedStyle } from "../led/compositor";
import { Framebuffer } from "../led/framebuffer";
import type { TickerItem } from "../types";
import type { LedStrip } from "./led-strip";

/** Widest canvas tile; the tape is split across as many as it needs. */
export const MAX_TILE_PX = 8192;

/**
 * Most memory the tiles may take. Past it (a 16-row strip snapped to full screen has huge dots),
 * the tape is rendered at a lower pitch and scaled up: steps stay whole LEDs, dot edges soften.
 */
export const MAX_TAPE_BYTES = 96 * 1024 * 1024;

/**
 * How the strip sits in its window, in whole device pixels (ADR 0003). Only whole LEDs show, and
 * what's left over is an even margin around them (spec 1.1.3): under one LED across, under a pixel
 * per row down. A window resized to any size never shows a partial LED column or row.
 */
export interface TapeGeometry {
  /** LED pitch in device pixels: a whole number, so every scroll step is exactly one LED. */
  readonly devPitch: number;
  /** Whole LEDs across the window (at least 1). */
  readonly viewCols: number;
  /** The tape's height in device pixels (`rows` x `devPitch`). */
  readonly canvasHeight: number;
  /** The tape's height in CSS pixels, and its top, centring it vertically in the window. */
  readonly cssHeight: number;
  readonly cssTop: number;
  /** The visible LEDs' width in CSS pixels (`viewCols` LEDs), and their left, centring them. */
  readonly cssWidth: number;
  readonly cssLeft: number;
  /** One LED in CSS pixels: the scroll step. */
  readonly stepCss: number;
  /** The device-pixel ratio used (a bad one counts as 1). */
  readonly ratio: number;
}

/** Fits `rows` LEDs to a `cssWidth` x `cssHeight` window at device-pixel ratio `dpr`. */
export function tapeGeometry(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  rows: number,
): TapeGeometry {
  const ratio = dpr > 0 ? dpr : 1;
  const devPitch = Math.max(1, Math.floor((cssHeight * ratio) / rows));
  const canvasHeight = rows * devPitch;
  const viewCols = Math.max(1, Math.floor((cssWidth * ratio) / devPitch));
  const viewWidth = viewCols * devPitch;
  // Centred on a whole device pixel, or every row and column would blur.
  const margin = (size: number, used: number) =>
    Math.max(0, Math.floor((size * ratio - used) / 2)) / ratio;
  return {
    devPitch,
    viewCols,
    canvasHeight,
    cssHeight: canvasHeight / ratio,
    cssTop: margin(cssHeight, canvasHeight),
    cssWidth: viewWidth / ratio,
    cssLeft: margin(cssWidth, viewWidth),
    stepCss: devPitch / ratio,
    ratio,
  };
}

/**
 * The pitch to render the tape at so `cols` x `rows` LEDs fit in `maxBytes` (RGBA): `devPitch`
 * when they fit, otherwise the largest whole pitch that does (at least 1).
 */
export function renderPitch(
  cols: number,
  rows: number,
  devPitch: number,
  maxBytes = MAX_TAPE_BYTES,
): number {
  const bytes = (pitch: number) => cols * rows * pitch * pitch * 4;
  let pitch = devPitch;
  while (pitch > 1 && bytes(pitch) > maxBytes) pitch--;
  return pitch;
}

/** Splits `totalCols` LEDs into tiles no wider than `maxPx` device pixels. */
export function tiles(
  totalCols: number,
  devPitch: number,
  maxPx = MAX_TILE_PX,
): { start: number; cols: number }[] {
  const per = Math.max(1, Math.floor(maxPx / devPitch));
  const out = [];
  for (let start = 0; start < totalCols; start += per) {
    out.push({ start, cols: Math.min(per, totalCols - start) });
  }
  return out;
}

/** The scroll as a Web Animation: one loop of `period` LEDs, a whole LED per step (spec 2.1). */
export function scrollAnimation(period: number, stepCss: number, speed: number) {
  return {
    keyframes: [
      { transform: "translateX(0)" },
      { transform: `translateX(${-period * stepCss}px)` },
    ],
    options: {
      duration: (period / speed) * 1000,
      iterations: Number.POSITIVE_INFINITY,
      easing: `steps(${period})`,
    },
  };
}

/**
 * Shows a `LedStrip` in a window and scrolls it. The tape is drawn once into canvas tiles and
 * moved by a compositor transform in whole-LED steps, so no JavaScript runs per frame: on macOS
 * this cut a scrolling strip from ~24% to ~9% of a core against a redraw-every-step loop (#135).
 */
export class TapeView {
  /** The whole LEDs that fit the window; it clips the tape, so no partial LED shows. */
  private readonly viewport: HTMLDivElement;
  private readonly wrapper: HTMLDivElement;
  private animation: Animation | undefined;
  private canvases: HTMLCanvasElement[] = [];
  private items: readonly TickerItem[] = [];
  private stale: ReadonlySet<TickerItem> = new Set();
  private paused = false;
  private readonly compositor: Compositor;
  /** LEDs per second (spec default 32). */
  speed = 32;
  /** One LED in CSS pixels, as last laid out. */
  private stepCss = 1;

  constructor(
    private readonly container: HTMLElement,
    private readonly strip: LedStrip,
    makeCompositor: () => Compositor,
    private style: LedStyle = DEFAULT_LED_STYLE,
  ) {
    this.compositor = makeCompositor();
    this.viewport = document.createElement("div");
    Object.assign(this.viewport.style, { position: "absolute", overflow: "hidden" });
    this.wrapper = document.createElement("div");
    Object.assign(this.wrapper.style, {
      position: "absolute",
      left: "0",
      top: "0",
      display: "flex",
      willChange: "transform",
    });
    this.viewport.append(this.wrapper);
    container.append(this.viewport);
  }

  /**
   * Lays the strip out for the container's current size and starts it scrolling. Items in `stale`
   * draw dimmed with a mark (design.md, "Stale data").
   */
  layout(
    items: readonly TickerItem[] = this.items,
    now = new Date(),
    stale: ReadonlySet<TickerItem> = this.stale,
  ): void {
    this.items = items;
    this.stale = stale;
    const g = tapeGeometry(
      this.container.clientWidth,
      this.container.clientHeight,
      window.devicePixelRatio,
      this.strip.rows,
    );
    this.strip.layout(g.viewCols, items, now, stale);
    this.stepCss = g.stepCss;
    Object.assign(this.viewport.style, {
      left: `${g.cssLeft}px`,
      top: `${g.cssTop}px`,
      width: `${g.cssWidth}px`,
      height: `${g.cssHeight}px`,
    });
    const board = this.strip.board;
    this.canvases = tileCanvases(board.cols, board.rows, g);
    this.wrapper.replaceChildren(...this.canvases);
    this.paint();
    // Carry the position over (a clock changing width relayouts), instead of jumping to the start.
    const was = Number(this.animation?.currentTime ?? 0);
    this.animation?.cancel();
    const { keyframes, options } = scrollAnimation(this.strip.period, g.stepCss, this.speed);
    this.animation = this.wrapper.animate(keyframes, options);
    this.animation.currentTime = options.duration > 0 ? was % options.duration : 0;
    this.setPaused(this.paused);
  }

  /**
   * The item under a point in the window (client coordinates), or null. The tape's position comes
   * from its laid-out box, which includes the scroll transform, so it's right mid-scroll.
   */
  itemAt(clientX: number, clientY: number): TickerItem | null {
    const view = this.viewport.getBoundingClientRect();
    if (clientX < view.left || clientX >= view.right) return null;
    if (clientY < view.top || clientY >= view.bottom) return null;
    const box = this.wrapper.getBoundingClientRect();
    return this.strip.itemAt(Math.floor((clientX - box.left) / this.stepCss));
  }

  /** How often to call `tick`: every second while a clock shows seconds, else every minute. */
  get tickMs(): number {
    return this.strip.tickMs;
  }

  /** Repaints when the clocks' time changes; lays out again if the loop length changed. */
  tick(now = new Date()): void {
    const change = this.strip.tick(now);
    if (change === "relayout") this.layout(this.items, now, this.stale);
    else if (change === "repaint") this.paint();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.animation?.pause();
    else this.animation?.play();
  }

  /** Stops scrolling and removes the tape, so a replaced view frees its canvases. */
  dispose(): void {
    this.animation?.cancel();
    this.animation = undefined;
    this.viewport.remove();
    this.canvases = [];
  }

  setStyle(style: LedStyle): void {
    this.style = style;
    this.paint();
  }

  /** Draws the tape into its tiles: only on layout and content changes, never per frame. */
  private paint(): void {
    paintTiles(this.canvases, this.strip.board, this.compositor, this.style);
  }
}

/**
 * Canvases for a board `cols` x `rows` LEDs, split into tiles (see {@link tiles}) and sized for
 * `g`, side by side. Each knows its first column (`data-start`) for {@link paintTiles}.
 */
export function tileCanvases(cols: number, rows: number, g: TapeGeometry): HTMLCanvasElement[] {
  const pitch = renderPitch(cols, rows, g.devPitch);
  return tiles(cols, pitch).map(({ start, cols: n }) => {
    const canvas = document.createElement("canvas");
    canvas.width = n * pitch;
    canvas.height = rows * pitch;
    // Laid out at the full pitch; scaled up by the browser only if memory capped `pitch`.
    canvas.style.width = `${(n * g.devPitch) / g.ratio}px`;
    canvas.style.height = `${g.cssHeight}px`;
    canvas.style.flex = "none";
    canvas.dataset.start = String(start);
    return canvas;
  });
}

/**
 * Draws `board` into the tiles from {@link tileCanvases}: on layout and changes, never per frame.
 * Given the board the tiles show now (`before`, the same size), only tiles whose LEDs changed are
 * drawn again: a moved price repaints its tile, not the whole tape.
 */
export function paintTiles(
  canvases: readonly HTMLCanvasElement[],
  board: Framebuffer,
  compositor: Compositor,
  style: LedStyle,
  before?: Framebuffer,
): void {
  const same = before?.cols === board.cols && before.rows === board.rows ? before : undefined;
  for (const canvas of canvases) {
    const start = Number(canvas.dataset.start);
    const cols = Math.round(canvas.width / (canvas.height / board.rows));
    const tile = new Framebuffer(cols, board.rows);
    let changed = same === undefined;
    for (let row = 0; row < board.rows; row++) {
      const from = (row * board.cols + start) * 3;
      const leds = board.data.subarray(from, from + cols * 3);
      if (!changed && same) {
        const was = same.data.subarray(from, from + cols * 3);
        changed = leds.some((v, i) => v !== was[i]);
      }
      tile.data.set(leds, row * cols * 3);
    }
    if (!changed) continue;
    const ctx = canvas.getContext("2d");
    if (ctx) compositor.draw(ctx, tile, style, canvas.width, canvas.height);
  }
}
