/** Longest frame step counted, so the strip never jumps after sleep or a hidden window. */
const MAX_STEP_MS = 100;

/**
 * The marquee's position (docs/spec.md 2.1, 4.1): moves left at `speed` LEDs per second and wraps
 * after the content plus a gap, so the strip loops seamlessly. The LED style draws at the whole-LED
 * {@link ledOffset} and only needs a redraw when it changes; the clean style draws at the
 * fractional {@link offset}.
 */
export class Scroller {
  private position = 0;
  private width = 0;
  /** Held still (the tray's Pause, or the pointer over the ticker). */
  paused = false;

  constructor(
    /** LEDs per second (spec default 40). */
    public speed = 40,
    /** Blank LEDs between the end of the content and its next start. */
    public gap = 24,
  ) {}

  /** One loop of the strip: content plus gap. */
  get period(): number {
    return this.width + this.gap;
  }

  /** How far the content has moved left, in LEDs, within one period (fractional). */
  get offset(): number {
    return this.position;
  }

  /** The offset in whole LEDs, for the LED style. */
  get ledOffset(): number {
    // A hair of slack, so accumulated float error (39.99999…) never holds an LED back a frame.
    return Math.floor(this.position + 1e-6);
  }

  /** Sets the content's width, keeping the position within the new period. */
  setContentWidth(width: number): void {
    this.width = Math.max(0, width);
    if (this.period > 0) this.position %= this.period;
  }

  /** Moves on by `dtMs` milliseconds; true if the whole-LED offset changed (redraw needed). */
  advance(dtMs: number): boolean {
    if (this.paused || this.period <= 0 || !(dtMs > 0)) return false;
    const before = this.ledOffset;
    this.position =
      (this.position + (this.speed * Math.min(dtMs, MAX_STEP_MS)) / 1000) % this.period;
    return this.ledOffset !== before;
  }
}
