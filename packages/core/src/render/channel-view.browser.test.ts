// ChannelView in a real browser (#63): the board the ticker window plays. Goldens of each step
// (renderer-change skill) at fixed times: animations are paused and moved by hand.
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { Compositor } from "../led/compositor";
import type { LedImage } from "../led/image";
import { COLORS } from "../led/palette";
import {
  NCAAF_FINAL,
  NFL_FINAL,
  NFL_FINAL_NYG_PHI,
  NFL_LIVE,
  NFL_LIVE_MIA_DAL,
  NHL_LIVE,
} from "../testing/games";
import { AAPL, MSFT_DOWN, type QuoteItem, SAMPLE_COINS, SAMPLE_STOCKS } from "../testing/quotes";
import { LADDER, SAMPLE_CLOCKS, SAMPLE_HEADLINES, SAMPLE_NOW } from "../testing/specimens";
import type { TickerItem } from "../types";
import { newsPage, pageHold } from "./cards";
import {
  type Channel,
  FADE_S,
  FIRST_HOLD_S,
  FLASH_S,
  PULSE_LEVELS,
  PULSE_S,
  SHORT_HOLD_S,
  SLIDE_S,
} from "./channel";
import { ChannelView } from "./channel-view";

const compositor = () =>
  new Compositor((w, h) => {
    const layer = new OffscreenCanvas(w, h);
    const ctx = layer.getContext("2d");
    if (!ctx) throw new Error("no 2D offscreen canvas");
    return { image: layer, ctx };
  });

const TIMES: Channel = {
  key: "times",
  label: "TIMES",
  short: "TIME",
  color: [190, 150, 255],
  items: SAMPLE_CLOCKS,
};
const NEWS: Channel = {
  key: "news",
  label: "NEWS",
  short: "NEWS",
  color: COLORS.text,
  items: SAMPLE_HEADLINES.slice(1, 3),
};
/** Live and final games only: a start time would show in the test machine's zone. */
const GAMES: Channel = {
  key: "nfl",
  label: "NFL",
  short: "NFL",
  color: [255, 70, 60],
  items: [NFL_LIVE, NHL_LIVE, NCAAF_FINAL],
};
/**
 * One league's channel in the order the scores plugin sends it when KC is followed (#236;
 * `board-cards-32-nfl.png`): KC's final, then the live game, then the rest.
 */
const NFL: Channel = {
  key: "espn-scores/NFL",
  label: "NFL",
  short: "NFL",
  color: [255, 70, 60],
  items: [NFL_FINAL, NFL_LIVE_MIA_DAL, NFL_FINAL_NYG_PHI],
};
const STOCKS: Channel = {
  key: "stocks",
  label: "STOCKS",
  short: "MKT",
  color: COLORS.up,
  items: SAMPLE_STOCKS,
};
const CRYPTO: Channel = {
  key: "crypto",
  label: "CRYPTO",
  short: "CRY",
  color: [247, 147, 26],
  items: SAMPLE_COINS,
};
/** STOCKS with one quote replaced by `quote` (matched by id). */
const moved = (quote: QuoteItem): Channel => ({
  ...STOCKS,
  items: STOCKS.items.map((item) => (item.id === quote.id ? quote : item)),
});
const EMPTY: Channel = {
  key: "weather",
  label: "WEATHER",
  short: "WX",
  color: [0, 230, 230],
  items: [],
};

/** How long NEWS holds its two pages. */
const title = (i: number) => newsPage(NEWS.items[i] as TickerItem & { kind: "headline" }).title;
const HOLD_1 = pageHold(title(0));
const HOLD_2 = pageHold(title(1));

/**
 * Screenshots leave the animations where the test put them: by default they're run to their end,
 * which ends the channel and slides to the next.
 */
const STILL = { screenshotOptions: { animations: "allow" } } as const;

let view: ChannelView | undefined;
afterEach(() => view?.dispose());

/**
 * A board `rows` tall in a box the size of the mockup's board pictures at 4 px per LED: 301
 * columns. Paused, so tests move its animations by hand.
 */
function board(name: string, rows: 16 | 32, channels: Channel[], width = 1204): HTMLElement {
  document.body.style.margin = "0";
  document.body.style.background = "#000";
  const box = document.createElement("div");
  box.dataset.testid = name;
  Object.assign(box.style, {
    position: "relative",
    width: `${width}px`,
    height: `${rows * 4}px`,
    overflow: "hidden",
    background: "#000",
  });
  document.body.replaceChildren(box);
  view = new ChannelView(box, rows, LADDER, compositor);
  view.now = () => SAMPLE_NOW;
  view.setPaused(true);
  view.setChannels(channels, SAMPLE_NOW);
  return box;
}

function animations(box: HTMLElement): Animation[] {
  return box.getAnimations({ subtree: true });
}

/** The one scroll animation running, moved to `ms`. */
function scrollTo(box: HTMLElement, ms: number): Animation {
  const [scroll] = animations(box);
  if (!scroll) throw new Error("no scroll");
  scroll.currentTime = ms;
  return scroll;
}

/** The live dots' pulses (#239): the animations that run forever. */
function pulsesOf(box: HTMLElement): Animation[] {
  return animations(box).filter(
    (a) => a.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY,
  );
}

/** The changed values' flashes: the animations `FLASH_S` long. */
function flashesOf(box: HTMLElement): Animation[] {
  return animations(box).filter((a) => a.effect?.getComputedTiming().duration === FLASH_S * 1000);
}

/** The change of channel, if one is running (the ended scroll stays until it's over). */
function slideOf(box: HTMLElement): Animation | undefined {
  return animations(box).find((a) => a.effect?.getComputedTiming().duration === SLIDE_S * 1000);
}

/** Ends the channel on screen and waits for the slide to the next one to start. */
async function endChannel(box: HTMLElement): Promise<Animation> {
  const [scroll] = animations(box);
  if (!scroll) throw new Error("no scroll");
  scroll.finish();
  await expect.poll(() => slideOf(box)).toBeDefined();
  return slideOf(box) as Animation;
}

/**
 * Stubs the OS's reduced-motion setting at `on`. `set` changes it the way the OS does: the media
 * query's `change` listeners run.
 */
function reducedMotion(on: boolean) {
  let matches = on;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const query = "(prefers-reduced-motion: reduce)";
  const list = {
    get matches() {
      return matches;
    },
    media: query,
    addEventListener: (_: string, fn: (event: MediaQueryListEvent) => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: (event: MediaQueryListEvent) => void) =>
      listeners.delete(fn),
  } as unknown as MediaQueryList;
  const real = window.matchMedia.bind(window);
  vi.spyOn(window, "matchMedia").mockImplementation((q) =>
    q.includes("reduced-motion") ? list : real(q),
  );
  return {
    set(value: boolean) {
      matches = value;
      for (const fn of listeners) fn({ matches: value, media: query } as MediaQueryListEvent);
    },
    listeners: () => listeners.size,
  };
}

/** The item under LED column `col`, row `row` of the board. */
function itemAtLed(box: HTMLElement, col: number, row: number): TickerItem | null {
  const rect = box.getBoundingClientRect();
  return view?.itemAt(rect.left + col * 4 + 2, rect.top + row * 4 + 2) ?? null;
}

describe("ChannelView goldens", () => {
  it("TIMES on 32 rows: the label, and the clocks centered and held", async () => {
    const box = board("channel-times-32", 32, [TIMES, NEWS]);
    scrollTo(box, 0);
    await expect
      .element(page.getByTestId("channel-times-32"))
      .toMatchScreenshot("channel-times-32", STILL);
  });

  it("TIMES on 16 rows: the short label, the clocks from the left", async () => {
    const box = board("channel-times-16", 16, [TIMES]);
    scrollTo(box, 0);
    await expect
      .element(page.getByTestId("channel-times-16"))
      .toMatchScreenshot("channel-times-16", STILL);
  });

  it("games on 32 rows: framed matchups, live and final, from the left", async () => {
    const box = board("channel-games-32", 32, [GAMES]);
    scrollTo(box, 0);
    await expect
      .element(page.getByTestId("channel-games-32"))
      .toMatchScreenshot("channel-games-32", STILL);
  });

  it("games on 16 rows: one-line matchups", async () => {
    const box = board("channel-games-16", 16, [GAMES]);
    scrollTo(box, 0);
    await expect
      .element(page.getByTestId("channel-games-16"))
      .toMatchScreenshot("channel-games-16", STILL);
  });

  it("the NFL channel on 32 rows: its label, a followed team's final first, then live", async () => {
    const box = board("channel-nfl-32", 32, [NFL]);
    scrollTo(box, 0);
    await expect
      .element(page.getByTestId("channel-nfl-32"))
      .toMatchScreenshot("channel-nfl-32", STILL);
  });

  it("the NFL channel on 16 rows: the short label, one-line matchups", async () => {
    const box = board("channel-nfl-16", 16, [NFL]);
    scrollTo(box, 0);
    await expect
      .element(page.getByTestId("channel-nfl-16"))
      .toMatchScreenshot("channel-nfl-16", STILL);
  });

  it("NEWS on 32 rows, its first page in place", async () => {
    const box = board("channel-news-32-start", 32, [NEWS, TIMES]);
    scrollTo(box, 0);
    await expect
      .element(page.getByTestId("channel-news-32-start"))
      .toMatchScreenshot("channel-news-32-start", STILL);
  });

  it("NEWS half way through fading its first page out: the label and unlit LEDs stay", async () => {
    const box = board("channel-news-32-fade", 32, [NEWS, TIMES]);
    // 3 of the 6 steps out: the page at half brightness.
    scrollTo(box, (HOLD_1 + FADE_S * 0.4) * 1000);
    await expect
      .element(page.getByTestId("channel-news-32-fade"))
      .toMatchScreenshot("channel-news-32-fade", STILL);
  });

  it("NEWS after the change: the second page whole, in place", async () => {
    const box = board("channel-news-32-page2", 32, [NEWS, TIMES]);
    scrollTo(box, (HOLD_1 + 2 * FADE_S + 1) * 1000);
    await expect
      .element(page.getByTestId("channel-news-32-page2"))
      .toMatchScreenshot("channel-news-32-page2", STILL);
  });

  it("NEWS on 16 rows: one page, the short label", async () => {
    const box = board("channel-news-16", 16, [NEWS, TIMES]);
    scrollTo(box, 0);
    await expect
      .element(page.getByTestId("channel-news-16"))
      .toMatchScreenshot("channel-news-16", STILL);
  });

  it("mid-slide from NEWS up to TIMES: both on the board, labels and all", async () => {
    const box = board("channel-slide-32", 32, [NEWS, TIMES]);
    const slide = await endChannel(box);
    slide.pause();
    slide.currentTime = (SLIDE_S * 1000) / 2;
    await expect
      .element(page.getByTestId("channel-slide-32"))
      .toMatchScreenshot("channel-slide-32", STILL);
  });

  it.each([32, 16] as const)("games on %i rows, the live dots at their dimmest", async (rows) => {
    const name = `channel-games-${rows}-pulse`;
    const box = board(name, rows, [GAMES]);
    scrollTo(box, 0);
    const pulses = pulsesOf(box);
    expect(pulses).toHaveLength(2);
    for (const pulse of pulses) pulse.currentTime = (PULSE_S / 2) * 1000;
    await expect.element(page.getByTestId(name)).toMatchScreenshot(name, STILL);
  });

  it.each([
    ["stocks", 32, STOCKS],
    ["stocks", 16, STOCKS],
    ["crypto", 32, CRYPTO],
    ["crypto", 16, CRYPTO],
  ] as const)("%s on %i rows: quote cards from the left", async (key, rows, channel) => {
    const name = `channel-${key}-${rows}`;
    const box = board(name, rows, [channel]);
    scrollTo(box, 0);
    await expect.element(page.getByTestId(name)).toMatchScreenshot(name, STILL);
  });

  it.each([32, 16] as const)("stocks on %i rows, a moved price mid-flash", async (rows) => {
    const name = `channel-stocks-${rows}-flash`;
    const box = board(name, rows, [STOCKS]);
    view?.setPaused(false);
    // AAPL, the first card, so the flash is on screen.
    view?.setChannels([moved({ ...AAPL, price: 233.18 })], SAMPLE_NOW);
    for (const animation of animations(box)) animation.pause();
    scrollTo(box, 0);
    const [flash] = flashesOf(box);
    if (!flash) throw new Error("no flash");
    flash.currentTime = (FLASH_S * 1000) / 2;
    await expect.element(page.getByTestId(name)).toMatchScreenshot(name, STILL);
  });

  it("a stale card: half brightness and the 2x2 mark", async () => {
    const stale = new Set<TickerItem>([SAMPLE_CLOCKS[1] as TickerItem]);
    const box = board("channel-times-32-stale", 32, [{ ...TIMES, stale }]);
    scrollTo(box, 0);
    await expect
      .element(page.getByTestId("channel-times-32-stale"))
      .toMatchScreenshot("channel-times-32-stale", STILL);
  });
});

describe("ChannelView: the live dot pulses (#239)", () => {
  afterEach(() => vi.restoreAllMocks());

  /** The pulse overlays: canvases laid over the tape, not its tiles. */
  const overlays = (box: HTMLElement) =>
    [...box.querySelectorAll("canvas")].filter((c) => c.style.position === "absolute");

  it("lays one small canvas over each live dot, and pulses it from when the channel plays", () => {
    const box = board("pulse", 32, [GAMES]);
    const dots = overlays(box);
    expect(dots).toHaveLength(2);
    for (const dot of dots) {
      // 3 x 3 LEDs at 4 CSS px each, on whole LEDs, at the dot's row.
      expect([dot.style.width, dot.style.height, dot.style.top]).toEqual(["12px", "12px", "12px"]);
      expect(Number.parseFloat(dot.style.left) % 4).toBe(0);
      expect(dot.parentElement?.style.display).toBe("flex");
    }
    // The scroll first, then a pulse per dot; all paused with the board.
    const [scroll, ...rest] = animations(box);
    expect(scroll?.effect?.getComputedTiming().iterations).toBe(1);
    expect(rest).toEqual(pulsesOf(box));
    expect(pulsesOf(box).map((p) => p.playState)).toEqual(["paused", "paused"]);
    view?.setPaused(false);
    expect(pulsesOf(box).map((p) => p.playState)).toEqual(["running", "running"]);
    view?.setPaused(true);
    expect(pulsesOf(box).map((p) => p.playState)).toEqual(["paused", "paused"]);
  });

  it("steps through whole brightness levels, never laying the card out again", () => {
    const box = board("pulse-levels", 32, [GAMES]);
    const tiles = [...box.querySelectorAll("canvas")].filter((c) => !c.style.position);
    const before = tiles.map((c) => c.toDataURL());
    const [pulse] = pulsesOf(box);
    const dot = overlays(box)[0];
    if (!pulse || !dot) throw new Error("no pulse");
    const levels = new Set<string>();
    for (let t = 0; t < PULSE_S * 1000; t += 10) {
      pulse.currentTime = t;
      levels.add(getComputedStyle(dot).opacity);
    }
    // Full, three steps between, dimmest: PULSE_LEVELS + 1 levels.
    expect(levels.size).toBe(PULSE_LEVELS + 1);
    expect(tiles.map((c) => c.toDataURL())).toEqual(before);
  });

  it("shows a still dot with reduced motion", () => {
    reducedMotion(true);
    const box = board("pulse-still", 32, [GAMES]);
    expect(overlays(box)).toEqual([]);
    expect(pulsesOf(box)).toEqual([]);
  });

  it("stills the dots when reduced motion turns on mid-channel, and pulses them when it's off (#255)", () => {
    const motion = reducedMotion(false);
    const box = board("pulse-switch", 32, [GAMES]);
    view?.setPaused(false);
    const tiles = [...box.querySelectorAll("canvas")].filter((c) => !c.style.position);
    const [scroll] = animations(box);
    expect(pulsesOf(box)).toHaveLength(2);
    motion.set(true);
    expect(overlays(box)).toEqual([]);
    expect(pulsesOf(box)).toEqual([]);
    motion.set(false);
    expect(overlays(box)).toHaveLength(2);
    expect(pulsesOf(box).map((p) => p.playState)).toEqual(["running", "running"]);
    // Not laid out again: the same tiles and the same scroll.
    expect([...box.querySelectorAll("canvas")].filter((c) => !c.style.position)).toEqual(tiles);
    expect(animations(box)[0]).toBe(scroll);
    // A disposed view stops listening.
    view?.dispose();
    view = undefined;
    expect(motion.listeners()).toBe(0);
  });

  it("stops a channel's pulses when it leaves the board", async () => {
    const box = board("pulse-leave", 32, [GAMES, TIMES]);
    const pulses = pulsesOf(box);
    expect(pulses).toHaveLength(2);
    const slide = await endChannel(box);
    slide.finish();
    await expect.poll(() => pulses.map((p) => p.playState)).toEqual(["idle", "idle"]);
    expect(overlays(box)).toEqual([]);
  });
});

describe("ChannelView: a moved price flashes", () => {
  afterEach(() => vi.restoreAllMocks());

  const overlays = (box: HTMLElement) =>
    [...box.querySelectorAll("canvas")].filter((c) => c.style.position === "absolute");
  const tiles = (box: HTMLElement) =>
    [...box.querySelectorAll("canvas")].filter((c) => !c.style.position);

  /** A playing STOCKS board on 32 rows. */
  function playing(name: string): HTMLElement {
    const box = board(name, 32, [STOCKS]);
    view?.setPaused(false);
    return box;
  }

  it("lays one canvas over just the price that moved, on whole LEDs, then takes it off", async () => {
    const box = playing("flash");
    // MSFT, the third card: `$426.19` becomes `$425.07`, the same width, so nothing moves.
    view?.setChannels([moved({ ...MSFT_DOWN, price: 425.07 })], SAMPLE_NOW);
    const [canvas, ...more] = overlays(box);
    expect(more).toEqual([]);
    if (!canvas) throw new Error("no flash");
    // The price: Big, 14 rows from row 17, at 4 CSS px per LED.
    expect([canvas.style.top, canvas.style.height]).toEqual(["68px", "56px"]);
    expect(Number.parseFloat(canvas.style.left) % 4).toBe(0);
    expect(Number.parseFloat(canvas.style.width) % 4).toBe(0);
    expect(canvas.parentElement?.style.display).toBe("flex");
    const [flash] = flashesOf(box);
    expect(flash?.effect?.getComputedTiming().iterations).toBe(1);
    flash?.finish();
    await expect.poll(() => overlays(box)).toEqual([]);
  });

  it("repaints only the tiles the price is on, keeps the scroll, and draws the flash once", () => {
    // Wide enough for more than one tile.
    const box = board("flash-scroll", 32, [
      { ...STOCKS, items: [...SAMPLE_STOCKS, ...SAMPLE_COINS] },
    ]);
    view?.setPaused(false);
    const [scroll] = animations(box);
    if (!scroll) throw new Error("no scroll");
    scroll.currentTime = 2_000;
    const before = tiles(box);
    expect(before.length).toBeGreaterThan(1);
    const draw = vi.spyOn(Compositor.prototype, "draw");
    const items = [...SAMPLE_STOCKS, ...SAMPLE_COINS].map((item) =>
      item.id === MSFT_DOWN.id ? { ...MSFT_DOWN, price: 425.07 } : item,
    );
    view?.setChannels([{ ...STOCKS, items }], SAMPLE_NOW);
    expect(tiles(box)).toEqual(before);
    expect(animations(box)[0]).toBe(scroll);
    expect(flashesOf(box)).toHaveLength(1);
    // MSFT's price lies in the first tile: that tile and the flash's canvas. Painting it all
    // again would be the label, every tile and the flash.
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it("flashes a price that changed width too, after laying the channel out again", () => {
    const box = playing("flash-wider");
    view?.setChannels([moved({ ...MSFT_DOWN, price: 1_426.19 })], SAMPLE_NOW);
    expect(flashesOf(box)).toHaveLength(1);
    expect(overlays(box)).toHaveLength(1);
  });

  it("doesn't flash what didn't change, or a quote new to the channel", () => {
    const box = playing("flash-none");
    view?.setChannels([{ ...STOCKS, items: [...STOCKS.items] }], SAMPLE_NOW);
    const added = { ...MSFT_DOWN, id: "quote:NEW", price: 1 };
    view?.setChannels([{ ...STOCKS, items: [...STOCKS.items, added] }], SAMPLE_NOW);
    expect(flashesOf(box)).toEqual([]);
    expect(overlays(box)).toEqual([]);
  });

  it("replaces a flash still up when the price moves again", () => {
    const box = playing("flash-again");
    view?.setChannels([moved({ ...MSFT_DOWN, price: 425.07 })], SAMPLE_NOW);
    view?.setChannels([moved({ ...MSFT_DOWN, price: 424.5 })], SAMPLE_NOW);
    expect(overlays(box)).toHaveLength(1);
    expect(flashesOf(box).filter((a) => a.playState !== "idle")).toHaveLength(1);
  });

  it("ends a flash when the board pauses", () => {
    const box = playing("flash-pause");
    view?.setChannels([moved({ ...MSFT_DOWN, price: 425.07 })], SAMPLE_NOW);
    view?.setPaused(true);
    expect(overlays(box)).toEqual([]);
  });

  it("doesn't flash on a paused board", () => {
    const box = board("flash-paused", 32, [STOCKS]);
    view?.setChannels([moved({ ...MSFT_DOWN, price: 425.07 })], SAMPLE_NOW);
    expect(flashesOf(box)).toEqual([]);
  });

  it("doesn't flash with reduced motion", () => {
    reducedMotion(true);
    const box = playing("flash-still");
    view?.setChannels([moved({ ...MSFT_DOWN, price: 425.07 })], SAMPLE_NOW);
    expect(flashesOf(box)).toEqual([]);
    expect(overlays(box)).toEqual([]);
  });

  it("takes a flash off with its channel", async () => {
    const box = playing("flash-leave");
    view?.setChannels([moved({ ...MSFT_DOWN, price: 425.07 })], SAMPLE_NOW);
    const [flash] = flashesOf(box);
    view?.dispose();
    view = undefined;
    expect(flash?.playState).toBe("idle");
    expect(overlays(box)).toEqual([]);
  });
});

describe("ChannelView", () => {
  it("draws whole-pixel tiles and plays the channel with one scroll animation", () => {
    const box = board("tiles", 32, [NEWS]);
    const pitch = Math.floor((128 * window.devicePixelRatio) / 32);
    for (const canvas of box.querySelectorAll("canvas")) {
      expect(canvas.width % pitch).toBe(0);
      expect(canvas.height).toBe(32 * pitch);
    }
    expect(animations(box)).toHaveLength(1);
    expect(animations(box)[0]?.playState).toBe("paused");
  });

  it("holds a channel that fits for 4.5 s, and plays news pages for their holds and fades", () => {
    let box = board("short", 32, [TIMES]);
    expect(animations(box)[0]?.effect?.getComputedTiming().duration).toBe(SHORT_HOLD_S * 1000);
    box = board("pages", 32, [NEWS]);
    // Hold, out and in, hold, out.
    const want = (HOLD_1 + HOLD_2 + 3 * FADE_S) * 1000;
    expect(animations(box)[0]?.effect?.getComputedTiming().duration).toBeCloseTo(want);
  });

  it("opens the page shown: none while it's faded out, then the next", () => {
    const box = board("click", 32, [NEWS]);
    scrollTo(box, (HOLD_1 - 1) * 1000);
    expect(itemAtLed(box, 100, 16)?.id).toBe(NEWS.items[0]?.id);
    // The last of the six steps out: dark.
    scrollTo(box, (HOLD_1 + FADE_S * 0.95) * 1000);
    expect(itemAtLed(box, 100, 16)).toBeNull();
    scrollTo(box, (HOLD_1 + FADE_S * 1.05) * 1000);
    expect(itemAtLed(box, 100, 16)?.id).toBe(NEWS.items[1]?.id);
    scrollTo(box, (HOLD_1 + 2 * FADE_S + 1) * 1000);
    expect(itemAtLed(box, 100, 16)?.id).toBe(NEWS.items[1]?.id);
  });

  it("slides to the next channel when one ends, then plays it, and wraps around", async () => {
    const box = board("cycle", 32, [NEWS, TIMES]);
    expect(itemAtLed(box, 20, 16)?.id).toBe(NEWS.items[0]?.id);
    const slide = await endChannel(box);
    expect(slide.effect?.getComputedTiming().duration).toBe(SLIDE_S * 1000);
    // During the slide nothing is clickable.
    expect(itemAtLed(box, 20, 16)).toBeNull();
    slide.finish();
    await expect.poll(() => itemAtLed(box, 85, 16)?.kind).toBe("clock");
    // TIMES ends; the board wraps back to NEWS.
    const back = await endChannel(box);
    back.finish();
    await expect.poll(() => itemAtLed(box, 20, 16)?.id).toBe(NEWS.items[0]?.id);
  });

  it("skips empty channels", async () => {
    const box = board("skip", 32, [EMPTY, TIMES, EMPTY]);
    expect(itemAtLed(box, 85, 16)?.kind).toBe("clock");
    // The only channel with something to show slides into itself.
    const slide = await endChannel(box);
    slide.finish();
    await expect.poll(() => itemAtLed(box, 85, 16)?.kind).toBe("clock");
  });

  it("is blank with nothing to show, and starts when something arrives", () => {
    const box = board("blank", 32, [EMPTY]);
    expect(box.querySelectorAll("canvas")).toHaveLength(0);
    view?.setChannels([EMPTY, TIMES], SAMPLE_NOW);
    expect(itemAtLed(box, 85, 16)?.kind).toBe("clock");
  });

  it("updates the channel on screen in place, at the same point in its scroll", () => {
    const box = board("update", 32, [NEWS]);
    const at = FIRST_HOLD_S * 1000 + 2000;
    scrollTo(box, at);
    view?.setChannels([{ ...NEWS, items: [...SAMPLE_HEADLINES.slice(2, 4)] }], SAMPLE_NOW);
    const [scroll] = animations(box);
    expect(Number(scroll?.currentTime)).toBe(at);
    expect(scroll?.playState).toBe("paused");
  });

  it("keeps its layout when nothing changed, and repaints in place when the clocks turn", () => {
    const box = board("tick", 32, [TIMES]);
    const canvases = () => [...box.querySelectorAll("canvas")];
    const before = canvases();
    const pixels = () => before.map((c) => c.toDataURL()).join();
    const was = pixels();
    view?.setChannels([TIMES], SAMPLE_NOW);
    view?.tick(SAMPLE_NOW);
    expect(canvases()).toEqual(before);
    // 6:04 to 6:05: the same width, so the same tiles, repainted, and the same scroll.
    const [scroll] = animations(box);
    view?.tick(new Date(SAMPLE_NOW.getTime() + 60_000));
    expect(canvases()).toEqual(before);
    expect(pixels()).not.toBe(was);
    expect(animations(box)[0]).toBe(scroll);
  });

  it("draws a logo once it's ready, in place, at the same point in its scroll", () => {
    const withLogo = (team: typeof NFL_LIVE.home) => ({
      ...team,
      logo: `https://x.test/${team.id}`,
    });
    const game = { ...NFL_LIVE, away: withLogo(NFL_LIVE.away), home: withLogo(NFL_LIVE.home) };
    const box = board("logo", 32, [{ ...GAMES, items: [game, NHL_LIVE, NCAAF_FINAL] }]);
    const at = FIRST_HOLD_S * 1000;
    scrollTo(box, at);
    const canvases = () => [...box.querySelectorAll("canvas")];
    const before = canvases();
    const pixels = () => before.map((c) => c.toDataURL()).join();
    const was = pixels();
    const [scroll] = animations(box);
    const red: LedImage = {
      width: 14,
      height: 14,
      data: new Uint8ClampedArray(14 * 14 * 4).map((_, i) =>
        i % 4 === 1 || i % 4 === 2 ? 0 : 255,
      ),
      mask: new Uint8Array(14 * 14).fill(1),
    };
    if (!view) throw new Error("no view");
    view.logo = () => red;
    view.redraw(SAMPLE_NOW);
    expect(canvases()).toEqual(before);
    expect(pixels()).not.toBe(was);
    expect(animations(box)[0]).toBe(scroll);
    expect(Number(scroll?.currentTime)).toBe(at);
  });

  it("resumes a slide paused half way without rewinding the channel going out", async () => {
    const box = board("pause-slide", 32, [NEWS, TIMES]);
    const outgoing = scrollTo(box, 0);
    const slide = await endChannel(box);
    view?.setPaused(false);
    view?.setPaused(true);
    expect(outgoing.playState).toBe("finished");
    expect(slide.playState).toBe("paused");
  });

  it("slides away from a channel that empties while it plays", async () => {
    const box = board("empties", 32, [NEWS, TIMES]);
    view?.setChannels([{ ...NEWS, items: [] }, TIMES], SAMPLE_NOW);
    await expect.poll(() => slideOf(box)).toBeDefined();
  });

  it("goes on from where a channel removed while it plays sat, not from the first", async () => {
    const box = board("removed", 32, [TIMES, NEWS, GAMES]);
    (await endChannel(box)).finish();
    await expect.poll(() => itemAtLed(box, 20, 16)?.id).toBe(NEWS.items[0]?.id);
    view?.setChannels([TIMES, GAMES], SAMPLE_NOW);
    await expect.poll(() => slideOf(box)).toBeDefined();
    slideOf(box)?.finish();
    await expect.poll(() => itemAtLed(box, 40, 16)?.kind).toBe("game");
  });

  it("keeps that place through more updates while the removed channel slides in", async () => {
    const box = board("removed-sliding", 32, [TIMES, NEWS, GAMES]);
    const slide = await endChannel(box);
    view?.setChannels([TIMES, GAMES], SAMPLE_NOW);
    view?.setChannels([TIMES, GAMES], SAMPLE_NOW);
    slide.finish();
    await expect.poll(() => slideOf(box) !== slide && slideOf(box)).toBeTruthy();
    slideOf(box)?.finish();
    await expect.poll(() => itemAtLed(box, 40, 16)?.kind).toBe("game");
  });

  it("wraps to the first channel when the last one is removed while it plays", async () => {
    const box = board("removed-last", 32, [NEWS, TIMES]);
    (await endChannel(box)).finish();
    await expect.poll(() => itemAtLed(box, 85, 16)?.kind).toBe("clock");
    view?.setChannels([NEWS], SAMPLE_NOW);
    await expect.poll(() => slideOf(box)).toBeDefined();
    slideOf(box)?.finish();
    await expect.poll(() => itemAtLed(box, 20, 16)?.id).toBe(NEWS.items[0]?.id);
  });

  it("holds while paused and goes on from the same place", async () => {
    const box = board("pause", 32, [NEWS]);
    view?.setPaused(false);
    const [scroll] = animations(box);
    await new Promise((r) => setTimeout(r, 150));
    view?.setPaused(true);
    await scroll?.ready;
    const held = Number(scroll?.currentTime);
    await new Promise((r) => setTimeout(r, 150));
    expect(Number(scroll?.currentTime)).toBe(held);
    view?.setPaused(false);
    await new Promise((r) => setTimeout(r, 150));
    expect(Number(scroll?.currentTime)).toBeGreaterThan(held);
  });
});
