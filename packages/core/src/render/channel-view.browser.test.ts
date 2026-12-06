// ChannelView in a real browser (#63): the board the ticker window plays. Goldens of each step
// (renderer-change skill) at fixed times: animations are paused and moved by hand.
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { Compositor } from "../led/compositor";
import { COLORS } from "../led/palette";
import { LADDER, SAMPLE_CLOCKS, SAMPLE_HEADLINES, SAMPLE_NOW } from "../testing/specimens";
import type { TickerItem } from "../types";
import { type Channel, channelScroll, FIRST_HOLD_S, SHORT_HOLD_S, SLIDE_S } from "./channel";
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
const EMPTY: Channel = {
  key: "weather",
  label: "WEATHER",
  short: "WX",
  color: [0, 230, 230],
  items: [],
};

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

  it("NEWS on 32 rows, its first page in place", async () => {
    const box = board("channel-news-32-start", 32, [NEWS, TIMES]);
    scrollTo(box, 0);
    await expect
      .element(page.getByTestId("channel-news-32-start"))
      .toMatchScreenshot("channel-news-32-start", STILL);
  });

  it("NEWS at the end of its scroll: the last page whole at the right edge, no black", async () => {
    const box = board("channel-news-32-end", 32, [NEWS, TIMES]);
    const scroll = scrollTo(box, 0);
    const end = Number(scroll.effect?.getComputedTiming().endTime);
    scroll.currentTime = end - 100;
    await expect
      .element(page.getByTestId("channel-news-32-end"))
      .toMatchScreenshot("channel-news-32-end", STILL);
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

  it("a stale card: half brightness and the 2x2 mark", async () => {
    const stale = new Set<TickerItem>([SAMPLE_CLOCKS[1] as TickerItem]);
    const box = board("channel-times-32-stale", 32, [{ ...TIMES, stale }]);
    scrollTo(box, 0);
    await expect
      .element(page.getByTestId("channel-times-32-stale"))
      .toMatchScreenshot("channel-times-32-stale", STILL);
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

  it("holds a channel that fits for 4.5 s, and scrolls a long one for its travel", () => {
    let box = board("short", 32, [TIMES]);
    expect(animations(box)[0]?.effect?.getComputedTiming().duration).toBe(SHORT_HOLD_S * 1000);
    box = board("long", 32, [NEWS]);
    // Two pages of 289 LEDs, 7 apart: the second ends at the right edge after 296 LEDs.
    const want = channelScroll(296, 4, 32).options.duration;
    expect(animations(box)[0]?.effect?.getComputedTiming().duration).toBeCloseTo(want);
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
