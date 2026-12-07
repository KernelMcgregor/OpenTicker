import { type Compositor, DEFAULT_LED_STYLE, type LedStyle } from "../led/compositor";
import { Framebuffer, type Rgb } from "../led/framebuffer";
import type { TypeLadder } from "../led/type";
import type { TickerItem } from "../types";
import type { CardRows, LogoLookup, Pulse } from "./cards";
import {
  type Channel,
  type ChannelProgram,
  CONTENT_GAP,
  changedFlashes,
  channelPages,
  channelProgram,
  channelScroll,
  channelSlide,
  drawSideLabel,
  FLASH_COLOR,
  livePulse,
  PULSE_LOW,
  scrollTravel,
  sideWidth,
  valueFlash,
} from "./channel";
import {
  paintTiles,
  renderPitch,
  type TapeGeometry,
  tapeGeometry,
  tileCanvases,
} from "./tape-view";

/** A channel laid out for the board as it is now, and what it was laid out from. */
interface Laid {
  readonly channel: Channel;
  /** Which of its items were stale, in order. */
  readonly stale: readonly boolean[];
  readonly program: ChannelProgram;
  /** The content width it was laid out for. */
  readonly width: number;
  /** The clocks' time step it shows (`now / tickMs`), for channels that show the time. */
  readonly step: number;
}

/** A channel on screen: its label and tape, and the tape's scroll. */
interface Slot {
  /** Replaced in place when a new layout is the same size (a clock turning). */
  laid: Laid;
  readonly el: HTMLDivElement;
  readonly tape: HTMLDivElement;
  /** Pages only: the unlit LEDs, still under the tape while its lit LEDs fade. */
  readonly grid: HTMLDivElement | undefined;
  /** The channel's play: its scroll, or its pages. */
  scroll: Animation | undefined;
  /** One small canvas over each pulsing dot on the tape (#239). */
  pulses: HTMLCanvasElement[];
  /** One small canvas over each value flashing now, removed when its flash ends. */
  flashes: HTMLCanvasElement[];
}

/**
 * Plays channels on the board (docs/design.md, Looks: Cards): each channel's cards hold, scroll
 * once, stop with the last card at the right edge and hold, then the whole board slides up to the
 * next channel. A channel of pages (headlines) shows one page at a time, held, then faded to the
 * next (News pages); after the last one fades, the board slides up. A channel is laid out into
 * a tape once, when its items change or its clocks turn, and painted into canvas tiles; every
 * move is a Web Animation in whole-LED steps, so no JavaScript runs per frame (like `TapeView`,
 * #135). A live dot pulses the same way: a canvas the size of the dot over it, whose opacity is
 * animated; the tape is never drawn again for it. A value that changed (a price) flashes the same
 * way: a canvas over just that value, shown briefly. Empty channels are skipped.
 */
export class ChannelView {
  /** The whole LEDs that fit the window; it clips the board, so no partial LED shows. */
  private readonly viewport: HTMLDivElement;
  /** Holds the channels on screen; moved up during a change of channel. */
  private readonly stage: HTMLDivElement;
  private readonly compositor: Compositor;
  private channels: readonly Channel[] = [];
  /** Laid-out channels by key, reused until their items, the size or the time change. */
  private readonly laid = new Map<string, Laid>();
  private current: Slot | undefined;
  /** The channel sliding in, during a change of channel. */
  private incoming: Slot | undefined;
  private slide: Animation | undefined;
  /** The channel on screen when config removed it, and the one to go on to after it. */
  private removed: { readonly key: string; readonly next: string | undefined } | undefined;
  private paused = false;
  private g: TapeGeometry;
  /** LEDs per second (spec default 32). A change applies from the next channel. */
  speed = 32;
  /** The time clocks show when a channel starts on its own (tests fix it). */
  now: () => Date = () => new Date();
  /** Where cards get their logos (the ticker's `LogoStore`); placeholders without it. */
  logo: LogoLookup | undefined;
  /** The OS's reduced-motion setting, watched while the board is up (#255). */
  private readonly motion: MediaQueryList;

  constructor(
    private readonly container: HTMLElement,
    readonly rows: CardRows,
    private readonly ladder: TypeLadder,
    makeCompositor: () => Compositor,
    private style: LedStyle = DEFAULT_LED_STYLE,
  ) {
    this.compositor = makeCompositor();
    this.viewport = document.createElement("div");
    Object.assign(this.viewport.style, { position: "absolute", overflow: "hidden" });
    this.stage = document.createElement("div");
    Object.assign(this.stage.style, {
      position: "absolute",
      left: "0",
      top: "0",
      width: "100%",
      height: "100%",
      willChange: "transform",
    });
    this.viewport.append(this.stage);
    container.append(this.viewport);
    this.g = this.fit();
    this.motion = matchMedia(REDUCED_MOTION);
    this.motion.addEventListener("change", this.motionChanged);
  }

  /** The channels to play, in order. The one on screen is updated in place if it changed. */
  setChannels(channels: readonly Channel[], now = this.now()): void {
    const keys = new Set(channels.map((channel) => channel.key));
    const shown = (this.incoming ?? this.current)?.laid.channel.key;
    if (shown !== undefined && !keys.has(shown)) {
      // Go on from where it sat: the first channel after it, in the old order, that's still here.
      // Past the last one, the board wraps to the first. Removed already (more updates during
      // its slide): search on from the one it was going on to.
      const index = (k: string | undefined) => this.channels.findIndex((c) => c.key === k);
      const at = index(shown);
      const was = this.removed?.key === shown ? index(this.removed.next) : -1;
      const from = at >= 0 ? at + 1 : was >= 0 ? was : this.channels.length;
      const next = this.channels.slice(from).find((c) => keys.has(c.key))?.key;
      this.removed = { key: shown, next };
    }
    this.channels = channels;
    for (const key of this.laid.keys()) if (!keys.has(key)) this.laid.delete(key);
    if (this.incoming) return; // the slide's end picks the changes up
    if (this.current) this.refresh(now);
    else this.startFirst(now);
  }

  /** Lays the board out again for the container's current size, keeping the channel's place. */
  layout(now = this.now()): void {
    if (this.incoming) this.endSlide(now);
    this.g = this.fit();
    if (this.current) this.refresh(now, true);
    else this.startFirst(now);
  }

  /** How often to call `tick`: every second while a clock shows seconds, else every minute. */
  get tickMs(): number {
    const seconds = this.channels.some((channel) =>
      channel.items.some((item) => item.kind === "clock" && item.seconds === true),
    );
    return seconds ? 1_000 : 60_000;
  }

  /**
   * Logos became ready: every channel is laid out again when next shown, the one on screen now,
   * in place (a logo takes its placeholder's box, so nothing moves).
   */
  redraw(now = this.now()): void {
    this.laid.clear();
    if (this.current && !this.incoming) this.refresh(now);
  }

  /** The clocks turned: the channel on screen is laid out again if it shows the time. */
  tick(now = this.now()): void {
    if (this.current && !this.incoming) this.refresh(now);
  }

  /** The item under a point in the window (client coordinates), or null. */
  itemAt(clientX: number, clientY: number): TickerItem | null {
    const slot = this.current;
    if (!slot || this.incoming) return null;
    const clip = (slot.tape.parentElement as HTMLElement).getBoundingClientRect();
    if (clientX < clip.left || clientX >= clip.right) return null;
    if (clientY < clip.top || clientY >= clip.bottom) return null;
    // A page faded right out shows nothing to click.
    if (slot.grid && getComputedStyle(slot.tape).opacity === "0") return null;
    const col = Math.floor((clientX - slot.tape.getBoundingClientRect().left) / this.g.stepCss);
    const { spans } = slot.laid.program.tape;
    return spans.find((span) => col >= span.start && col < span.end)?.item ?? null;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    // During a slide the outgoing scroll has finished: playing it again would rewind it.
    for (const animation of this.incoming ? [this.slide] : [this.current?.scroll]) {
      if (paused) animation?.pause();
      else animation?.play();
    }
    // A paused board shows values as drawn: no flash held white.
    if (paused) for (const slot of [this.current, this.incoming]) if (slot) this.stopFlashes(slot);
    // A paused board stands still, live dots too.
    for (const animation of this.pulseAnimations(this.current)) {
      if (paused) animation.pause();
      else animation.play();
    }
  }

  setStyle(style: LedStyle): void {
    this.style = style;
    for (const slot of [this.current, this.incoming]) if (slot) this.paint(slot);
  }

  /** Stops everything and removes the board, so a replaced view frees its canvases. */
  dispose(): void {
    this.motion.removeEventListener("change", this.motionChanged);
    this.slide?.cancel();
    this.current?.scroll?.cancel();
    for (const slot of [this.current, this.incoming]) if (slot) this.drop(slot);
    this.current = undefined;
    this.incoming = undefined;
    this.viewport.remove();
  }

  // ---------- playing ----------

  /** Starts the first channel with something to show; an empty board if none has. */
  private startFirst(now: Date): void {
    const laid = this.after(undefined, now);
    if (!laid) return;
    this.current = this.mount(laid, 0);
    this.play(this.current, 0);
  }

  /**
   * Brings the channel on screen up to date. A new layout (new items, a clock turned, a resize)
   * replaces its tape in place at the same point in its scroll; an empty or removed channel
   * slides away.
   */
  private refresh(now: Date, force = false): void {
    const slot = this.current;
    if (!slot) return;
    const channel = this.channels.find((c) => c.key === slot.laid.channel.key);
    const laid = channel && this.layoutOf(channel, now);
    if (!laid) {
      this.beginSlide(now);
      return;
    }
    if (laid === slot.laid && !force) return;
    const changed = changedFlashes(slot.laid.program.tape, laid.program.tape);
    if (!force && this.sameSize(laid, slot.laid)) {
      // A clock turned or a price moved and nothing else did: repaint the tiles that changed,
      // keep the scroll.
      const before = slot.laid.program.tape.fb;
      slot.laid = laid;
      this.repaint(slot, before);
      this.flash(slot, changed);
      return;
    }
    const at = Number(slot.scroll?.currentTime ?? 0);
    slot.scroll?.cancel();
    this.drop(slot);
    this.current = this.mount(laid, 0);
    this.play(this.current, at);
    this.flash(this.current, changed);
  }

  /** Starts `slot`'s scroll or pages `atMs` in; when they end, the next channel slides up. */
  private play(slot: Slot, atMs: number): void {
    const { program } = slot.laid;
    const { keyframes, options } =
      program.kind === "pages"
        ? channelPages(program.tape.spans, this.g.stepCss, reduceMotion())
        : channelScroll(
            scrollTravel(program.tape.fb.cols, slot.laid.width),
            this.g.stepCss,
            this.speed,
          );
    const scroll = slot.tape.animate(keyframes, options);
    slot.scroll = scroll;
    scroll.currentTime = Math.min(atMs, options.duration);
    scroll.onfinish = () => {
      if (this.current === slot && !this.incoming) this.beginSlide(this.now());
    };
    if (this.paused) scroll.pause();
    this.startPulses(slot);
  }

  /** Slides the board up to the next channel with something to show. */
  private beginSlide(now: Date): void {
    const from = this.current;
    const next = this.after(from?.laid.channel.key, now);
    if (!next) {
      // Nothing left to show.
      from?.scroll?.cancel();
      if (from) this.drop(from);
      this.current = undefined;
      return;
    }
    if (!from) {
      this.startFirst(now);
      return;
    }
    this.incoming = this.mount(next, this.g.cssHeight);
    const { keyframes, options } = channelSlide(this.rows, this.g.stepCss, reduceMotion());
    const slide = this.stage.animate(keyframes, options);
    this.slide = slide;
    slide.onfinish = () => {
      if (this.slide === slide) this.endSlide(this.now());
    };
    if (this.paused) slide.pause();
  }

  /** The slide is over: the incoming channel takes the board and starts its scroll. */
  private endSlide(now: Date): void {
    const slot = this.incoming;
    if (!slot) return;
    this.current?.scroll?.cancel();
    if (this.current) this.drop(this.current);
    this.slide?.cancel();
    this.slide = undefined;
    this.incoming = undefined;
    slot.el.style.top = "0px";
    this.current = slot;
    this.refresh(now);
    // Unless the refresh replaced it, or found it empty and started sliding away from it.
    if (this.current === slot && !this.incoming) this.play(slot, 0);
  }

  /**
   * The first channel after `key` (or from the start) that has something to show, laid out. A
   * removed `key` goes on from the channel that followed it.
   */
  private after(key: string | undefined, now: Date): Laid | undefined {
    const n = this.channels.length;
    const index = (k: string | undefined) => this.channels.findIndex((c) => c.key === k);
    let from = key === undefined ? -1 : index(key);
    if (from < 0 && key !== undefined && this.removed?.key === key) {
      from = Math.max(-1, index(this.removed.next) - 1);
    }
    for (let i = 1; i <= n; i++) {
      const channel = this.channels[(from + i + n) % n];
      const laid = channel && this.layoutOf(channel, now);
      if (laid) return laid;
    }
    return undefined;
  }

  // ---------- layout and paint ----------

  /** Fits the viewport to the container in whole LEDs. */
  private fit(): TapeGeometry {
    const g = tapeGeometry(
      this.container.clientWidth,
      this.container.clientHeight,
      window.devicePixelRatio,
      this.rows,
    );
    Object.assign(this.viewport.style, {
      left: `${g.cssLeft}px`,
      top: `${g.cssTop}px`,
      width: `${g.cssWidth}px`,
      height: `${g.cssHeight}px`,
    });
    return g;
  }

  /** LEDs to the right of the label. */
  private get contentCols(): number {
    return Math.max(1, this.g.viewCols - sideWidth(this.rows) - CONTENT_GAP);
  }

  /** `channel` laid out now: the cached layout if nothing it shows has changed. */
  private layoutOf(channel: Channel, now: Date): Laid | undefined {
    const width = this.contentCols;
    const was = this.laid.get(channel.key);
    if (was && this.fresh(was, channel, width, now)) return was;
    const program = channelProgram(channel, {
      rows: this.rows,
      ladder: this.ladder,
      now,
      width,
      logo: this.logo,
    });
    if (!program) {
      this.laid.delete(channel.key);
      return undefined;
    }
    const { tickMs } = program.tape;
    const laid: Laid = {
      channel,
      stale: channel.items.map((item) => channel.stale?.has(item) === true),
      program,
      width,
      step: Math.floor(now.getTime() / tickMs),
    };
    this.laid.set(channel.key, laid);
    return laid;
  }

  /** Whether `laid` still shows `channel` as it is, at this width and time. */
  private fresh(laid: Laid, channel: Channel, width: number, now: Date): boolean {
    const was = laid.channel;
    if (laid.width !== width) return false;
    if (was.label !== channel.label || was.short !== channel.short) return false;
    if (was.color.some((v, i) => v !== channel.color[i])) return false;
    if (was.items.length !== channel.items.length) return false;
    for (let i = 0; i < channel.items.length; i++) {
      const item = channel.items[i] as TickerItem;
      if (item !== was.items[i]) return false;
      if ((channel.stale?.has(item) === true) !== laid.stale[i]) return false;
    }
    const { tape } = laid.program;
    return !tape.ticks || Math.floor(now.getTime() / tape.tickMs) === laid.step;
  }

  /** Whether `a` can be painted into `b`'s tiles and timing: the same label, tape, spans and holds. */
  private sameSize(a: Laid, b: Laid): boolean {
    const [ta, tb] = [a.program.tape, b.program.tape];
    return (
      a.program.kind === b.program.kind &&
      a.width === b.width &&
      ta.fb.cols === tb.fb.cols &&
      a.channel.label === b.channel.label &&
      a.channel.short === b.channel.short &&
      a.channel.color.every((v, i) => v === b.channel.color[i]) &&
      ta.spans.length === tb.spans.length &&
      ta.spans.every((span, i) => {
        const other = tb.spans[i];
        // Pages that hold for different times need a new animation, not just a repaint.
        return span.start === other?.start && span.end === other.end && span.hold === other.hold;
      })
    );
  }

  /** Builds `laid`'s label and tape at `top` (CSS pixels) on the stage, painted. */
  private mount(laid: Laid, top: number): Slot {
    const { g } = this;
    const el = document.createElement("div");
    Object.assign(el.style, {
      position: "absolute",
      left: "0",
      top: `${top}px`,
      width: `${g.cssWidth}px`,
      height: `${g.cssHeight}px`,
    });
    const labelCols = sideWidth(this.rows) + CONTENT_GAP;
    const label = document.createElement("div");
    Object.assign(label.style, { position: "absolute", left: "0", top: "0", display: "flex" });
    label.append(...tileCanvases(labelCols, this.rows, g));
    const clip = document.createElement("div");
    Object.assign(clip.style, {
      position: "absolute",
      left: `${labelCols * g.stepCss}px`,
      top: "0",
      width: `${laid.width * g.stepCss}px`,
      height: `${g.cssHeight}px`,
      overflow: "hidden",
    });
    const tape = document.createElement("div");
    Object.assign(tape.style, {
      position: "absolute",
      left: "0",
      top: "0",
      display: "flex",
      // Pages fade by opacity: on the compositor from the start, not from the first fade.
      willChange: "transform, opacity",
    });
    tape.append(...tileCanvases(laid.program.tape.fb.cols, this.rows, g));
    let grid: HTMLDivElement | undefined;
    if (laid.program.kind === "pages") {
      grid = document.createElement("div");
      Object.assign(grid.style, { position: "absolute", left: "0", top: "0", display: "flex" });
      grid.append(...tileCanvases(laid.width, this.rows, g));
      clip.append(grid);
    }
    clip.append(tape);
    el.append(label, clip);
    this.stage.append(el);
    const slot: Slot = { laid, el, tape, grid, scroll: undefined, pulses: [], flashes: [] };
    this.paint(slot);
    return slot;
  }

  /** Draws a slot's label and tape into their tiles: on layout and changes, never per frame. */
  private paint(slot: Slot): void {
    const labelTiles = slot.el.firstElementChild?.querySelectorAll("canvas") ?? [];
    const label = new Framebuffer(sideWidth(this.rows) + CONTENT_GAP, this.rows);
    drawSideLabel(label, 0, slot.laid.channel, this.rows, this.ladder);
    paintTiles([...labelTiles], label, this.compositor, this.style);
    const tiles = tapeTiles(slot);
    const { fb } = slot.laid.program.tape;
    if (!slot.grid) {
      paintTiles(tiles, fb, this.compositor, this.style);
      this.paintPulses(slot, this.style);
      return;
    }
    // Pages fade their lit LEDs only: the unlit grid stays still under them.
    const gridTiles = [...slot.grid.querySelectorAll("canvas")];
    paintTiles(gridTiles, new Framebuffer(slot.laid.width, this.rows), this.compositor, this.style);
    const lit = { ...this.style, unlit: 0 };
    paintTiles(tiles, fb, this.compositor, lit);
    this.paintPulses(slot, lit);
  }

  /**
   * Draws a slot's new tape into its tiles over `before`, the tape they show (the same size, and
   * the same label): only the tiles whose LEDs changed.
   */
  private repaint(slot: Slot, before: Framebuffer): void {
    const style = this.slotStyle(slot);
    const { fb } = slot.laid.program.tape;
    paintTiles(tapeTiles(slot), fb, this.compositor, style, before);
    this.paintPulses(slot, style);
  }

  /**
   * Lays a canvas over each pulsing dot on `slot`'s tape, holding the dot at `PULSE_LOW`, at the
   * tiles' pitch so its LEDs fall exactly on theirs. It starts transparent (the tape's full-bright
   * dot shows) and pulses once the channel plays. None with reduced motion: the dot stays still.
   */
  private paintPulses(slot: Slot, style: LedStyle): void {
    for (const canvas of slot.pulses) this.removePulse(canvas);
    slot.pulses = [];
    if (reduceMotion()) return;
    const dim = (v: number) => Math.round(v * PULSE_LOW);
    for (const p of slot.laid.program.tape.pulses) {
      const canvas = this.overlay(slot, p, style, ([r, g, b]) => [dim(r), dim(g), dim(b)]);
      canvas.style.opacity = "0";
      slot.pulses.push(canvas);
    }
    if (slot.scroll) this.startPulses(slot);
  }

  /**
   * Flashes each of `boxes` on `slot`'s tape (docs/design.md, Color meaning): a canvas over just
   * that value with its lit LEDs in `FLASH_COLOR`, shown for `FLASH_S` and then removed. The tape
   * isn't drawn again. None with reduced motion, or on a paused board; pausing ends one.
   */
  private flash(slot: Slot, boxes: readonly Pulse[]): void {
    if (boxes.length === 0 || reduceMotion() || this.paused) return;
    // A flash still up shows the value before this one: it goes.
    this.stopFlashes(slot);
    const style = this.slotStyle(slot);
    const { keyframes, options } = valueFlash();
    for (const box of boxes) {
      const canvas = this.overlay(slot, box, style, (c) =>
        c[0] + c[1] + c[2] > 0 ? FLASH_COLOR : c,
      );
      slot.flashes.push(canvas);
      canvas.animate(keyframes, options).onfinish = () => {
        canvas.remove();
        slot.flashes = slot.flashes.filter((other) => other !== canvas);
      };
    }
  }

  /**
   * A canvas over `box` on `slot`'s tape, at the tiles' pitch so its LEDs fall exactly on theirs,
   * showing the tape's LEDs there through `recolor`.
   */
  private overlay(
    slot: Slot,
    box: Pulse,
    style: LedStyle,
    recolor: (c: Rgb) => Rgb,
  ): HTMLCanvasElement {
    const { g } = this;
    const { fb } = slot.laid.program.tape;
    const pitch = renderPitch(fb.cols, this.rows, g.devPitch);
    const leds = new Framebuffer(box.width, box.height);
    for (let j = 0; j < box.height; j++)
      for (let i = 0; i < box.width; i++)
        leds.set(i, j, recolor(fb.get(box.x + i, box.y + j) ?? [0, 0, 0]));
    const canvas = document.createElement("canvas");
    canvas.width = box.width * pitch;
    canvas.height = box.height * pitch;
    Object.assign(canvas.style, {
      position: "absolute",
      left: `${box.x * g.stepCss}px`,
      top: `${box.y * g.stepCss}px`,
      width: `${box.width * g.stepCss}px`,
      height: `${box.height * g.stepCss}px`,
      pointerEvents: "none",
      willChange: "opacity",
    });
    const ctx = canvas.getContext("2d");
    if (ctx) this.compositor.draw(ctx, leds, style, canvas.width, canvas.height);
    slot.tape.append(canvas);
    return canvas;
  }

  /**
   * Reduced motion turned on or off while the board plays (#255): the live dots on screen go
   * still or pulse again, and a flash goes, without laying anything out again. The slide and the
   * page fades read the setting when they start, so they follow from the next change.
   */
  private readonly motionChanged = (): void => {
    for (const slot of [this.current, this.incoming]) {
      if (!slot) continue;
      if (reduceMotion()) this.stopFlashes(slot);
      this.paintPulses(slot, this.slotStyle(slot));
    }
  };

  /** The style `slot`'s tape is painted in: lit LEDs only over a still grid for pages. */
  private slotStyle(slot: Slot): LedStyle {
    return slot.grid ? { ...this.style, unlit: 0 } : this.style;
  }

  /** Pulses `slot`'s dots that aren't pulsing yet: from when its channel starts to play. */
  private startPulses(slot: Slot): void {
    const { keyframes, options } = livePulse();
    for (const canvas of slot.pulses) {
      if (canvas.getAnimations().length > 0) continue;
      const pulse = canvas.animate(keyframes, options);
      if (this.paused) pulse.pause();
    }
  }

  /** Takes `slot`'s flashes off at once: the values show as drawn. */
  private stopFlashes(slot: Slot): void {
    for (const canvas of slot.flashes) this.removePulse(canvas);
    slot.flashes = [];
  }

  private pulseAnimations(slot: Slot | undefined): Animation[] {
    return slot?.pulses.flatMap((canvas) => canvas.getAnimations()) ?? [];
  }

  private removePulse(canvas: HTMLCanvasElement): void {
    for (const animation of canvas.getAnimations()) animation.cancel();
    canvas.remove();
  }

  /** Takes `slot` off the board, stopping its pulses (a detached element's would run on). */
  private drop(slot: Slot): void {
    for (const canvas of [...slot.pulses, ...slot.flashes]) this.removePulse(canvas);
    slot.pulses = [];
    slot.flashes = [];
    slot.el.remove();
  }
}

/** A slot's tape tiles: not the pulse and flash canvases laid over them. */
function tapeTiles(slot: Slot): HTMLCanvasElement[] {
  return [...slot.tape.querySelectorAll<HTMLCanvasElement>(":scope > canvas[data-start]")];
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/** The OS asks for reduced motion: changes are cuts (design.md, Motion). */
function reduceMotion(): boolean {
  return matchMedia(REDUCED_MOTION).matches;
}
