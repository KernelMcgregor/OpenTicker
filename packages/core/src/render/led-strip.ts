import type { BitmapFont } from "../led/bdf";
import { Framebuffer, type LedRows } from "../led/framebuffer";
import type { TickerItem } from "../types";
import { type ItemSpan, paintStrip } from "./strip";
import { LedTarget } from "./target";

/**
 * A scrolling LED strip's content as a "tape": the items painted once, repeated so that one loop
 * (content plus gap) plus a full window is always there, at any scroll offset. `TapeView` shows
 * and scrolls it. Repainted only for new items or when the clocks' time changes: every minute, or
 * every second while a clock shows seconds.
 */
export class LedStrip {
  private tape: Framebuffer;
  private target: LedTarget;
  private items: readonly TickerItem[] = [];
  private stale: ReadonlySet<TickerItem> = new Set();
  private viewCols = 1;
  private width = 0;
  /** The last painted time, in `tickMs` steps. */
  private step = -1;
  /** How often the clocks' text changes: every second while a clock shows seconds. */
  tickMs = 60_000;
  /** Where each item sits in one loop, for clicks. */
  private spans: ItemSpan[] = [];
  /** One loop of the strip: content plus gap, in LEDs. */
  period = 0;

  constructor(
    private readonly font: BitmapFont,
    readonly rows: LedRows,
    /** Blank LEDs between loops. */
    private readonly gap = 24,
  ) {
    this.tape = new Framebuffer(1, rows);
    this.target = new LedTarget(this.tape, font);
  }

  /** The tape as a board: `period + viewCols + 1` columns. */
  get board(): Framebuffer {
    return this.tape;
  }

  /**
   * Paints `items` for a window `viewCols` LEDs wide, those in `stale` dimmed; returns the content
   * width in LEDs.
   */
  layout(
    viewCols: number,
    items: readonly TickerItem[],
    now: Date,
    stale: ReadonlySet<TickerItem> = new Set(),
  ): number {
    this.items = items;
    this.stale = stale;
    this.tickMs = items.some((item) => item.kind === "clock" && item.seconds) ? 1_000 : 60_000;
    this.viewCols = Math.max(1, Math.ceil(viewCols));
    this.build(now);
    return this.width;
  }

  /**
   * Repaints when the clocks' time changes (see `tickMs`). Returns `"same"`, `"repaint"` (same size), or `"relayout"`
   * when the content's width changed (a clock went 9:59 to 10:00), so the loop length changed.
   */
  tick(now: Date): "same" | "repaint" | "relayout" {
    if (Math.floor(now.getTime() / this.tickMs) === this.step) return "same";
    const before = this.period;
    this.build(now);
    return this.period === before ? "repaint" : "relayout";
  }

  /** The item drawn at tape column `col` (any loop), or null for a separator, the gap or none. */
  itemAt(col: number): TickerItem | null {
    if (this.period <= 0 || col < 0) return null;
    const c = Math.floor(col) % this.period;
    return this.spans.find((span) => c >= span.start && c < span.end)?.item ?? null;
  }

  private build(now: Date): void {
    const measure = new LedTarget(new Framebuffer(1, this.rows), this.font);
    // Measured by painting just off a board, where nothing is drawn.
    const spans: ItemSpan[] = [];
    this.width = paintStrip(measure, this.items, 1, now, this.stale, spans);
    this.spans = spans;
    this.period = this.width + this.gap;
    // One extra column, so the window's partial right-hand LED is there at every offset.
    const cols = this.period + this.viewCols + 1;
    if (this.tape.cols !== cols) {
      this.tape = new Framebuffer(cols, this.rows);
      this.target = new LedTarget(this.tape, this.font);
    }
    this.tape.clear();
    // Repeat the content so even a short strip fills the window at any offset.
    for (let x = 0; this.period > 0 && x < this.tape.cols; x += this.period) {
      paintStrip(this.target, this.items, x, now, this.stale);
    }
    this.step = Math.floor(now.getTime() / this.tickMs);
  }
}
