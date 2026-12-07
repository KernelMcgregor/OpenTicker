// Channels (docs/design.md, Channels and Looks; ADRs 0019, 0020): the board plays one module at a
// time, with a side label in the channel's color. This file is the pure part: the label, the tape
// of cards a channel scrolls, and its timing, as the mockup's `drawChannel()`, `vtext()`,
// `program()` and `tick()` in docs/design-refs/board-mockup.html. `ChannelView` plays them.
// Nothing here knows a source: a channel is a label, a color and items (ADR 0004).
import { Framebuffer, type Rgb } from "../led/framebuffer";
import { COLORS } from "../led/palette";
import { drawSprite, STALE_DOT } from "../led/sprites";
import { measureType, type TypeLadder } from "../led/type";
import type { TickerItem } from "../types";
import { type CardRows, type Flash, type LogoLookup, layoutCard, type Pulse } from "./cards";
import { STALE_BRIGHTNESS, STALE_MARK_GAP } from "./strip";

/** What a channel is, whatever fills it. */
export interface ChannelSpec {
  /** Stable while the channel exists: what tapes are cached by. */
  readonly key: string;
  /** Its name on the 32-row board, e.g. `TIMES`. */
  readonly label: string;
  /** Its name on the 16-row board, e.g. `TIME`. */
  readonly short: string;
  /** The label block's color. */
  readonly color: Rgb;
}

/** A channel and what it shows now. */
export interface Channel extends ChannelSpec {
  readonly items: readonly TickerItem[];
  /** Items whose data has gone stale: drawn dimmed, with a mark (design.md). */
  readonly stale?: ReadonlySet<TickerItem>;
}

/** The side label's width in LEDs: 10 columns on the standard board, 8 on the compact one. */
export function sideWidth(rows: CardRows): number {
  return rows === 32 ? 10 : 8;
}

/** Unlit columns between the side label and the content. */
export const CONTENT_GAP = 2;

/** LEDs of black between cards (`program()` in the mockup). */
export const CARD_GAP = 7;

/** The longest label drawn, before it's cut to the board's height. */
const MAX_LABEL = 12;

const BLACK: Rgb = [0, 0, 0];

/** `text` cut to whole characters whose width fits `max` LEDs. */
function fitLength(text: string, max: number, ladder: TypeLadder): string {
  let chars = [...text.toUpperCase()].slice(0, MAX_LABEL);
  while (chars.length > 0 && measureType(chars.join(""), ladder.small) - 1 > max) {
    chars = chars.slice(0, -1);
  }
  return chars.join("");
}

/**
 * The side label with its left edge at `x`: a block `sideWidth(rows)` wide and the board's height
 * in `color`, with the channel's name (its short name on 16 rows) in black Small, set vertically,
 * reading bottom to top and centered both ways (`vtext()` in the mockup).
 */
export function drawSideLabel(
  fb: Framebuffer,
  x: number,
  channel: ChannelSpec,
  rows: CardRows,
  ladder: TypeLadder,
): void {
  const width = sideWidth(rows);
  fb.fillRect(x, 0, width, rows, channel.color);
  const font = ladder.small.font;
  const text = fitLength(rows === 32 ? channel.label : channel.short, rows, ladder);
  // The mockup's centering: the text's length less one, centered on the height; the font's
  // height centered across the block.
  const bottom = Math.floor((rows + measureType(text, ladder.small) - 1) / 2);
  const x0 = x + Math.floor((width - font.height) / 2);
  let pen = 0;
  for (const char of text) {
    const glyph = font.glyph(char.codePointAt(0) ?? 0);
    if (!glyph) continue;
    const top = font.ascent - (glyph.height + glyph.yOffset);
    for (let r = 0; r < glyph.rows.length; r++) {
      const bits = glyph.rows[r] ?? 0;
      for (let k = 0; k < glyph.width; k++) {
        if (((bits >>> (glyph.width - 1 - k)) & 1) === 0) continue;
        fb.set(x0 + top + r, bottom - (pen + glyph.xOffset + k), BLACK);
      }
    }
    pen += glyph.advance;
  }
}

/** Where an item sits on a tape, for clicks. */
export interface TapeSpan {
  readonly start: number;
  readonly end: number;
  readonly item: TickerItem;
  /** A page card's hold in seconds (`Card.hold`). */
  readonly hold?: number;
}

/** A channel's cards drawn once, side by side, ready to scroll. */
export interface ChannelTape {
  /** At least the content width: a short channel is centered in it. */
  readonly fb: Framebuffer;
  readonly spans: readonly TapeSpan[];
  /** How often its clocks change: every second while one shows seconds, else every minute. */
  readonly tickMs: number;
  /** Whether it shows the time, so it's laid out again when the clocks turn. */
  readonly ticks: boolean;
  /** The cards' pulsing LEDs (`Card.pulses`), on the tape. */
  readonly pulses: readonly Pulse[];
  /** The cards' values that flash when they change (`Card.flashes`), on the tape. */
  readonly flashes: readonly TapeFlash[];
}

/** A card's flashing value on the tape, keyed by its item and its place on the card. */
export interface TapeFlash extends Flash {
  readonly key: string;
}

/**
 * The widest a tape gets, in LEDs. Cards past it are left off: a channel that long would take
 * minutes to scroll, and its canvas tiles would need hundreds of megabytes.
 */
export const MAX_TAPE_COLS = 16_384;

/** What laying out a channel needs besides its items. */
export interface TapeContext {
  readonly rows: CardRows;
  readonly ladder: TypeLadder;
  readonly now: Date;
  /** LEDs to the right of the label: page cards (headlines) fill it; a short tape is centered. */
  readonly width: number;
  /** Where cards get their logos; placeholders without it. */
  readonly logo?: LogoLookup | undefined;
}

/**
 * Lays out `channel`'s items as cards, `CARD_GAP` apart, and draws them once into a tape. Kinds
 * with no card yet are left out. A stale card is drawn at half brightness with the 2×2 mark at
 * its top right. Returns `undefined` when nothing has a card: an empty channel is skipped.
 */
export function layoutTape(channel: Channel, ctx: TapeContext): ChannelTape | undefined {
  const width = Math.max(1, Math.floor(ctx.width));
  const cardCtx = { rows: ctx.rows, ladder: ctx.ladder, now: ctx.now, width, logo: ctx.logo };
  const placed: {
    x: number;
    width: number;
    item: TickerItem;
    stale: boolean;
    draw: Draw;
    hold: number | undefined;
    pulses: readonly Pulse[];
    flashes: readonly Flash[];
  }[] = [];
  const mark = STALE_MARK_GAP + STALE_DOT.width;
  let x = 0;
  for (const item of channel.items) {
    let card = layoutCard(item, cardCtx);
    if (!card) continue;
    const stale = channel.stale?.has(item) === true;
    // A stale page is laid out narrower, so the page and its mark still fill the width exactly.
    if (stale && card.hold !== undefined)
      card = layoutCard(item, { ...cardCtx, width: Math.max(1, width - mark) });
    if (!card) continue;
    const w = card.width + (stale ? mark : 0);
    const at = placed.length > 0 ? x + CARD_GAP : 0;
    if (placed.length > 0 && at + w > MAX_TAPE_COLS) break;
    placed.push({
      x: at,
      width: w,
      item,
      stale,
      draw: card.draw,
      hold: card.hold,
      pulses: card.pulses ?? [],
      flashes: card.flashes ?? [],
    });
    x = at + w;
  }
  if (placed.length === 0) return undefined;
  // A channel shorter than the board is centered and held (design.md, "Never a black bar").
  const shift = x < width ? Math.floor((width - x) / 2) : 0;
  const fb = new Framebuffer(Math.max(x, width), ctx.rows);
  for (const card of placed) {
    card.draw(fb, shift + card.x, 0);
    if (card.stale) {
      // `card.width` includes the mark's columns: the dot sits 1 LED after the card itself.
      dim(fb, shift + card.x, card.width, STALE_BRIGHTNESS);
      drawSprite(fb, shift + card.x + card.width - STALE_DOT.width, 1, STALE_DOT, {
        color: COLORS.muted,
      });
    }
  }
  const ticks = placed.some((card) => card.item.kind === "clock");
  const seconds = placed.some((card) => card.item.kind === "clock" && card.item.seconds === true);
  return {
    fb,
    spans: placed.map((card) => ({
      start: shift + card.x,
      end: shift + card.x + card.width,
      item: card.item,
      ...(card.hold !== undefined && { hold: card.hold }),
    })),
    tickMs: seconds ? 1_000 : 60_000,
    ticks,
    pulses: placed.flatMap((card) => card.pulses.map((p) => ({ ...p, x: shift + card.x + p.x }))),
    flashes: placed.flatMap((card) =>
      card.flashes.map((f, i) => ({ ...f, x: shift + card.x + f.x, key: `${card.item.id}#${i}` })),
    ),
  };
}

/**
 * The values on `after` to flash: those whose item was on `before` too, showing something else
 * (a price that moved). A card new to the channel doesn't flash.
 */
export function changedFlashes(before: ChannelTape, after: ChannelTape): TapeFlash[] {
  const was = new Map(before.flashes.map((f) => [f.key, f.value]));
  return after.flashes.filter((f) => {
    const value = was.get(f.key);
    return value !== undefined && value !== f.value;
  });
}

type Draw = (fb: Framebuffer, x: number, y?: number) => void;

/** Scales the colors in columns `x` to `x + width` by `k`, every row. */
function dim(fb: Framebuffer, x: number, width: number, k: number): void {
  const x0 = Math.max(0, x);
  const x1 = Math.min(fb.cols, x + width);
  for (let row = 0; row < fb.rows; row++) {
    for (let i = (row * fb.cols + x0) * 3; i < (row * fb.cols + x1) * 3; i++) {
      fb.data[i] = Math.round((fb.data[i] ?? 0) * k);
    }
  }
  fb.markChanged();
}

/**
 * How a channel plays. Cards scroll once (design.md, Looks: Cards); a channel whose cards are all
 * pages (headlines) shows them one at a time, each held, then faded to the next (News pages). The
 * program is chosen here, by what its cards are, never by source; `ChannelView` plays either.
 */
export type ChannelProgram =
  | { readonly kind: "scroll"; readonly tape: ChannelTape }
  | { readonly kind: "pages"; readonly tape: ChannelTape };

/** The program for `channel`, or `undefined` if it has nothing to show (skip it). */
export function channelProgram(channel: Channel, ctx: TapeContext): ChannelProgram | undefined {
  const tape = layoutTape(channel, ctx);
  if (!tape) return undefined;
  const pages = tape.spans.every((span) => span.hold !== undefined);
  return { kind: pages ? "pages" : "scroll", tape };
}

// ---------- timing (`tick()` in the mockup) ----------

/** Seconds the first card sits before the scroll starts. */
export const FIRST_HOLD_S = 1.2;
/** Seconds the last card holds at the right edge before the next channel. */
export const END_HOLD_S = 1.6;
/** Seconds a channel that fits the board is held. */
export const SHORT_HOLD_S = 4.5;
/** Seconds the board takes to slide up to the next channel. */
export const SLIDE_S = 0.55;
/** Seconds a page takes to fade out, and the next to fade in (`FADE` in the mockup). */
export const FADE_S = 0.45;
/** Brightness steps in a fade (`LEVELS` in the mockup). */
export const FADE_LEVELS = 6;

/** Seconds a live dot takes to pulse down and back up. */
export const PULSE_S = 1.2;
/** Brightness steps each way. */
export const PULSE_LEVELS = 4;
/** A pulsing dot's brightness at its dimmest. */
export const PULSE_LOW = 0.25;

/**
 * The live dot's pulse (docs/design.md, Color meaning), forever: the opacity of a copy of the dot
 * at `PULSE_LOW` laid over it, so the dot dims in `PULSE_LEVELS` whole steps and comes back. At
 * opacity 0 (the start, and when it isn't playing) the dot shows at full brightness.
 */
export function livePulse(): {
  keyframes: Keyframe[];
  options: { duration: number; iterations: number };
} {
  const easing = `steps(${PULSE_LEVELS})`;
  return {
    keyframes: [
      { offset: 0, opacity: 0, easing },
      { offset: 0.5, opacity: 1, easing },
      { offset: 1, opacity: 0 },
    ],
    options: { duration: PULSE_S * 1000, iterations: Number.POSITIVE_INFINITY },
  };
}

/** Seconds a changed value flashes (docs/design.md, Color meaning). */
export const FLASH_S = 0.3;
/** A flashing value's lit LEDs: white, whatever color the value is drawn in. */
export const FLASH_COLOR: Rgb = [0xff, 0xff, 0xff];

/**
 * A changed value's flash: a copy of it with its lit LEDs in `FLASH_COLOR`, laid over it, shown
 * for `FLASH_S` and then gone (no fill), so the new value shows as drawn.
 */
export function valueFlash(): { keyframes: Keyframe[]; options: { duration: number } } {
  return {
    keyframes: [{ opacity: 1 }, { opacity: 1 }],
    options: { duration: FLASH_S * 1000 },
  };
}

/** A Web Animation: keyframes and timing. */
export interface AnimationSpec {
  readonly keyframes: Keyframe[];
  readonly options: { duration: number; fill: "forwards" };
}

/** LEDs a tape `tapeCols` wide moves before its end reaches the right edge of `viewCols`. */
export function scrollTravel(tapeCols: number, viewCols: number): number {
  return Math.max(0, tapeCols - viewCols);
}

/**
 * A channel's scroll: hold, move `travel` LEDs left at `speed` LEDs a second in whole-LED steps,
 * stop with the last card at the right edge, hold. One that fits (`travel` 0) is held still.
 */
export function channelScroll(travel: number, stepCss: number, speed: number): AnimationSpec {
  const at = (x: number) => `translateX(${x}px)`;
  if (travel <= 0) {
    return {
      keyframes: [{ transform: at(0) }, { transform: at(0) }],
      options: { duration: SHORT_HOLD_S * 1000, fill: "forwards" },
    };
  }
  const moveS = travel / Math.max(1, speed);
  const total = FIRST_HOLD_S + moveS + END_HOLD_S;
  const end = at(-travel * stepCss);
  return {
    keyframes: [
      { offset: 0, transform: at(0) },
      // One LED per step: `steps(travel)` over `travel / speed` seconds.
      { offset: FIRST_HOLD_S / total, transform: at(0), easing: `steps(${travel})` },
      { offset: (FIRST_HOLD_S + moveS) / total, transform: end },
      { offset: 1, transform: end },
    ],
    options: { duration: total * 1000, fill: "forwards" },
  };
}

/**
 * The change of channel: the whole board, label included, moves up `rows` LEDs one row per step
 * over `SLIDE_S` (a cut, with reduced motion), bringing the next channel up under it.
 */
export function channelSlide(rows: number, stepCss: number, reduceMotion = false): AnimationSpec {
  return {
    keyframes: [
      { transform: "translateY(0px)", easing: `steps(${rows})` },
      { transform: `translateY(${-rows * stepCss}px)` },
    ],
    options: { duration: reduceMotion ? 0 : SLIDE_S * 1000, fill: "forwards" },
  };
}

/** A page on a tape of pages: where it starts and how long it's held. */
export interface PageSpan {
  readonly start: number;
  readonly hold?: number;
}

/**
 * A channel of pages (design.md, News pages), as the mockup's `tick()` plays them: each page
 * held, faded out in `FADE_LEVELS` brightness steps over `FADE_S`, the tape moved on to the next
 * page while it's dark, the next faded in the same way; after the last page fades out the channel
 * ends. The fade is the lit layer's opacity, `steps(n, start)`: 5/6, 4/6 … 0 out and 1/6 … 1 in,
 * the mockup's levels. With reduced motion pages change with a cut and nothing fades.
 */
export function channelPages(
  pages: readonly PageSpan[],
  stepCss: number,
  reduceMotion = false,
): AnimationSpec {
  const at = (page: PageSpan | undefined) => `translateX(${-(page?.start ?? 0) * stepCss}px)`;
  const fade = reduceMotion ? 0 : FADE_S;
  const easing = `steps(${FADE_LEVELS}, start)`;
  // Times in seconds; turned into offsets once the total is known.
  const frames: { t: number; transform: string; opacity: number; easing?: string }[] = [];
  let t = 0;
  frames.push({ t, transform: at(pages[0]), opacity: 1 });
  pages.forEach((page, i) => {
    t += page.hold ?? 0;
    const next = pages[i + 1];
    if (fade === 0) {
      // A cut: hold the page to its end, then the next one at once.
      frames.push({ t, transform: at(page), opacity: 1 });
      if (next) frames.push({ t, transform: at(next), opacity: 1 });
      return;
    }
    frames.push({ t, transform: at(page), opacity: 1, easing });
    t += fade;
    frames.push({ t, transform: at(page), opacity: 0 });
    if (!next) return;
    frames.push({ t, transform: at(next), opacity: 0, easing });
    t += fade;
    frames.push({ t, transform: at(next), opacity: 1 });
  });
  const total = Math.max(t, 0.001);
  return {
    keyframes: frames.map(({ t: time, easing: e, ...props }) => ({
      offset: Math.min(1, time / total),
      ...props,
      ...(e && { easing: e }),
    })),
    options: { duration: total * 1000, fill: "forwards" },
  };
}
