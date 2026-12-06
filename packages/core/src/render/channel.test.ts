import { describe, expect, it } from "vitest";
import stocks16Board from "../../../../docs/design-refs/board/board-cards-16-stocks.png?inline";
import times16Board from "../../../../docs/design-refs/board/board-cards-16-times.png?inline";
import crypto32Board from "../../../../docs/design-refs/board/board-cards-32-crypto.png?inline";
import news32Board from "../../../../docs/design-refs/board/board-cards-32-news.png?inline";
import stocks32Board from "../../../../docs/design-refs/board/board-cards-32-stocks.png?inline";
import times32Board from "../../../../docs/design-refs/board/board-cards-32-times.png?inline";
import { Framebuffer, type Rgb } from "../led/framebuffer";
import { COLORS } from "../led/palette";
import { NCAAF_FINAL, NFL_LIVE, NHL_LIVE } from "../testing/games";
import { decodePng, mismatches, type Pixels } from "../testing/png";
import { AAPL, MSFT_DOWN, SAMPLE_COINS, SAMPLE_STOCKS } from "../testing/quotes";
import {
  LADDER as ladder,
  SAMPLE_CLOCKS,
  SAMPLE_HEADLINES,
  SAMPLE_NOW,
} from "../testing/specimens";
import type { TickerItem } from "../types";
import { layoutCard, pageHold } from "./cards";
import {
  CARD_GAP,
  type Channel,
  CONTENT_GAP,
  changedFlashes,
  channelPages,
  channelProgram,
  channelScroll,
  channelSlide,
  drawSideLabel,
  END_HOLD_S,
  FADE_S,
  FIRST_HOLD_S,
  layoutTape,
  livePulse,
  MAX_TAPE_COLS,
  PULSE_LEVELS,
  PULSE_S,
  SHORT_HOLD_S,
  scrollTravel,
  sideWidth,
} from "./channel";

/** The mockup's channel colors (`CHANNELS` in board-mockup.html). */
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
  items: SAMPLE_HEADLINES,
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

/**
 * A board picture (docs/design-refs/board/, 4 screen pixels per LED) read back as LEDs: the
 * centre of each dot. Unlit dots (the mockup draws them at 5%) read as black.
 */
async function boardLeds(dataUrl: string, rows: number): Promise<Pixels> {
  const png = await decodePng(dataUrl);
  const pitch = 4;
  return {
    width: Math.floor(png.width / pitch),
    height: rows,
    at(x, y) {
      const c = png.at(x * pitch + 2, y * pitch + 2);
      return Math.max(...c) < 40 ? [0, 0, 0] : c;
    },
  };
}

/** The board as the mockup's `drawChannel()` draws it, the tape `offset` LEDs in. */
function frame(cols: number, channel: Channel, rows: 16 | 32, offset = 0): Framebuffer {
  const fb = new Framebuffer(cols, rows);
  drawSideLabel(fb, 0, channel, rows, ladder);
  const left = sideWidth(rows) + CONTENT_GAP;
  const tape = layoutTape(channel, { rows, ladder, now: SAMPLE_NOW, width: cols - left });
  if (!tape) throw new Error("empty channel");
  for (let y = 0; y < rows; y++) {
    for (let x = left; x < cols; x++) {
      const c = tape.fb.get(x - left + offset, y);
      if (c) fb.set(x, y, c);
    }
  }
  return fb;
}

describe("drawSideLabel", () => {
  it("is 10 columns on the standard board and 8 on the compact one", () => {
    expect(sideWidth(32)).toBe(10);
    expect(sideWidth(16)).toBe(8);
  });

  it("matches the TIMES board on 32 rows: label, gap and centered clocks, LED for LED", async () => {
    const ref = await boardLeds(times32Board, 32);
    expect(mismatches(frame(ref.width, TIMES, 32), ref)).toEqual([]);
  });

  it("matches the TIMES board on 16 rows: the short name, then the clocks from the left", async () => {
    const ref = await boardLeds(times16Board, 16);
    expect(mismatches(frame(ref.width, TIMES, 16), ref)).toEqual([]);
  });

  // The quote cards' logo boxes are left out: the mockup's tiles have brand colors the item lacks.
  const logoBoxes = (channel: Channel, rows: 16 | 32, width: number) => {
    const left = sideWidth(rows) + CONTENT_GAP;
    const tape = layoutTape(channel, { rows, ladder, now: SAMPLE_NOW, width: width - left });
    return (tape?.spans ?? []).map((span): [number, number, number, number] => {
      const rank = span.item.kind === "quote" && span.item.rank && !span.item.crypto;
      if (rows === 16) return [left + span.start + 1, 1, 14, 14];
      return [left + span.start + (rank ? 17 : 1), 4, 24, 24];
    });
  };

  it.each([
    ["STOCKS", 32, STOCKS, stocks32Board],
    ["CRYPTO", 32, CRYPTO, crypto32Board],
    ["STOCKS", 16, STOCKS, stocks16Board],
  ] as const)(
    "matches the %s board on %s rows, LED for LED, the logos aside",
    async (_, rows, channel, board) => {
      const ref = await boardLeds(board, rows);
      const skip = logoBoxes(channel, rows, ref.width);
      expect(mismatches(frame(ref.width, channel, rows), ref, skip)).toEqual([]);
    },
  );

  it("matches the NEWS label in white", async () => {
    const ref = await boardLeds(news32Board, 32);
    const fb = new Framebuffer(ref.width, 32);
    drawSideLabel(fb, 0, NEWS, 32, ladder);
    // The label and the two unlit columns after it; the page itself is cards.test.ts's.
    const skip: [number, number, number, number][] = [[12, 0, ref.width - 12, 32]];
    expect(mismatches(fb, ref, skip)).toEqual([]);
  });

  it("cuts a name too long for the board to whole letters", () => {
    const draw = (short: string) => {
      const fb = new Framebuffer(8, 16);
      drawSideLabel(fb, 0, { ...TIMES, short }, 16, ladder);
      return fb.data;
    };
    // 4x6 letters are 4 LEDs: four fit 16 rows (the last one's spacing doesn't count), five don't.
    expect(draw("OVERHEADS")).toEqual(draw("OVER"));
    expect(draw("OVER")).not.toEqual(draw("OVE"));
  });
});

describe("layoutTape", () => {
  const ctx = { rows: 32 as const, ladder, now: SAMPLE_NOW, width: 100 };

  it("puts the cards 7 LEDs apart and records where each item is", () => {
    const tape = layoutTape(TIMES, ctx);
    const widths = SAMPLE_CLOCKS.map((item) => layoutCard(item, ctx)?.width ?? 0);
    const total = widths.reduce((a, b) => a + b) + CARD_GAP * (widths.length - 1);
    expect(tape?.fb.cols).toBe(total);
    expect(tape?.spans.map((s) => s.item)).toEqual(SAMPLE_CLOCKS);
    expect(tape?.spans[1]?.start).toBe((widths[0] ?? 0) + CARD_GAP);
  });

  it("centers a channel narrower than the board in a tape the board's width", () => {
    const one = { ...TIMES, items: SAMPLE_CLOCKS.slice(0, 1) };
    const tape = layoutTape(one, { ...ctx, width: 200 });
    const w = layoutCard(SAMPLE_CLOCKS[0] as TickerItem, ctx)?.width ?? 0;
    expect(tape?.fb.cols).toBe(200);
    expect(tape?.spans[0]?.start).toBe(Math.floor((200 - w) / 2));
    expect(scrollTravel(tape?.fb.cols ?? 0, 200)).toBe(0);
  });

  it("leaves out kinds with no card yet, and is empty when nothing has one", () => {
    const text = { source: "s", updatedAt: 0, id: "t", kind: "text", text: "hi" } as const;
    expect(layoutTape({ ...TIMES, items: [text] }, ctx)).toBeUndefined();
    expect(layoutTape({ ...TIMES, items: [] }, ctx)).toBeUndefined();
    expect(channelProgram({ ...TIMES, items: [] }, ctx)).toBeUndefined();
    const tape = layoutTape({ ...TIMES, items: [text, ...SAMPLE_CLOCKS] }, ctx);
    expect(tape?.spans).toHaveLength(SAMPLE_CLOCKS.length);
  });

  it("dims a stale card to half and marks it with the 2x2 dot at its top right", () => {
    const first = SAMPLE_CLOCKS[0] as TickerItem;
    const fresh = layoutTape(TIMES, ctx);
    const stale = layoutTape({ ...TIMES, stale: new Set([first]) }, ctx);
    const w = layoutCard(first, ctx)?.width ?? 0;
    // A lit LED of the time, in Big at row 10.
    let at: [number, number] | undefined;
    for (let x = 0; x < w && !at; x++) if (fresh?.fb.isLit(x, 12)) at = [x, 12];
    if (!at) throw new Error("no lit LED");
    const lit: Rgb = fresh?.fb.get(...at) ?? [0, 0, 0];
    expect(stale?.fb.get(...at)).toEqual(lit.map((v) => Math.round(v * 0.5)));
    expect(stale?.spans[0]?.end).toBe(w + 3);
    expect(stale?.fb.get(w + 1, 1)).toEqual(COLORS.muted);
    expect(stale?.fb.get(w + 2, 2)).toEqual(COLORS.muted);
  });

  it("stops adding cards past MAX_TAPE_COLS", () => {
    const many = Array.from({ length: 400 }, (_, i) => ({ ...SAMPLE_CLOCKS[0], id: `c${i}` }));
    const tape = layoutTape({ ...TIMES, items: many as TickerItem[] }, ctx);
    expect(tape?.fb.cols).toBeLessThanOrEqual(MAX_TAPE_COLS);
    expect(tape?.spans.length).toBeLessThan(400);
  });

  it("ticks every minute when it shows clocks, every second with seconds, never without", () => {
    expect(layoutTape(TIMES, ctx)).toMatchObject({ ticks: true, tickMs: 60_000 });
    const seconds = SAMPLE_CLOCKS.map((c) => ({ ...c, seconds: true }));
    expect(layoutTape({ ...TIMES, items: seconds }, ctx)?.tickMs).toBe(1_000);
    expect(layoutTape(NEWS, ctx)?.ticks).toBe(false);
  });

  it("lays headlines out as pages the content's width, each with its hold", () => {
    const tape = layoutTape(NEWS, { ...ctx, width: 240 });
    expect(tape?.spans[0]).toMatchObject({ start: 0, end: 240 });
    expect(tape?.spans[1]?.start).toBe(240 + CARD_GAP);
    const title = (SAMPLE_HEADLINES[0] as { title: string }).title.toUpperCase();
    expect(tape?.spans[0]?.hold).toBe(pageHold(title));
    expect(layoutTape(TIMES, ctx)?.spans[0]?.hold).toBeUndefined();
  });

  it("fits a stale page and its mark in the width, so the mark shows", () => {
    const first = SAMPLE_HEADLINES[0] as TickerItem;
    const tape = layoutTape({ ...NEWS, stale: new Set([first]) }, { ...ctx, width: 240 });
    expect(tape?.spans[0]).toMatchObject({ start: 0, end: 240 });
    expect(tape?.fb.get(238, 1)).toEqual(COLORS.muted);
  });
});

describe("flashes", () => {
  const ctx = { rows: 32 as const, ladder, now: SAMPLE_NOW, width: 300 };
  const tape = (items: TickerItem[]) => {
    const t = layoutTape({ ...STOCKS, items }, ctx);
    if (!t) throw new Error("empty");
    return t;
  };

  it("puts each card's flashing values on the tape, keyed by item", () => {
    const t = tape([AAPL, MSFT_DOWN]);
    const second = t.spans[1]?.start ?? 0;
    expect(t.flashes.map((f) => [f.key, f.value])).toEqual([
      ["quote:AAPL#0", "$232.63"],
      ["quote:MSFT#0", "$426.19"],
    ]);
    expect(t.flashes[1]?.x).toBe(second + 45);
    expect(tape(SAMPLE_CLOCKS as TickerItem[]).flashes).toEqual([]);
  });

  it("flashes only the values that changed, on items that were there before", () => {
    const before = tape([AAPL, MSFT_DOWN]);
    const moved = { ...MSFT_DOWN, price: 427.5 };
    const added = { ...AAPL, id: "quote:NEW" };
    const after = tape([AAPL, moved, added]);
    expect(changedFlashes(before, after).map((f) => [f.key, f.value])).toEqual([
      ["quote:MSFT#0", "$427.50"],
    ]);
    // A move too small to show isn't a change on the board.
    expect(changedFlashes(before, tape([{ ...AAPL, price: 232.631 }, MSFT_DOWN]))).toEqual([]);
  });
});

describe("channelProgram", () => {
  const ctx = { rows: 32, ladder, now: SAMPLE_NOW, width: 240 } as const;

  it("plays a channel of headlines as pages, and anything else as a scroll", () => {
    expect(channelProgram(NEWS, ctx)?.kind).toBe("pages");
    expect(channelProgram(TIMES, ctx)?.kind).toBe("scroll");
    const mixed = { ...NEWS, items: [...SAMPLE_HEADLINES, ...SAMPLE_CLOCKS] };
    expect(channelProgram(mixed, ctx)?.kind).toBe("scroll");
    expect(channelProgram({ ...NEWS, items: [] }, ctx)).toBeUndefined();
  });
});

describe("timing", () => {
  it("holds a channel that fits the board for 4.5 s without moving", () => {
    const { keyframes, options } = channelScroll(0, 3, 32);
    expect(options.duration).toBe(SHORT_HOLD_S * 1000);
    expect(new Set(keyframes.map((k) => k.transform))).toEqual(new Set(["translateX(0px)"]));
  });

  it("holds, scrolls a LED per step at the speed, stops at the end and holds", () => {
    const travel = 64;
    const { keyframes, options } = channelScroll(travel, 3, 32);
    const total = FIRST_HOLD_S + 2 + END_HOLD_S;
    expect(options.duration).toBeCloseTo(total * 1000);
    expect(keyframes.map((k) => k.transform)).toEqual([
      "translateX(0px)",
      "translateX(0px)",
      "translateX(-192px)",
      "translateX(-192px)",
    ]);
    expect(keyframes[1]).toMatchObject({ easing: "steps(64)" });
    expect(keyframes[1]?.offset).toBeCloseTo(FIRST_HOLD_S / total);
    expect(keyframes[2]?.offset).toBeCloseTo((FIRST_HOLD_S + 2) / total);
  });

  it("slides the board up one row per step in 0.55 s, or cuts with reduced motion", () => {
    const slide = channelSlide(32, 2);
    expect(slide.keyframes).toEqual([
      { transform: "translateY(0px)", easing: "steps(32)" },
      { transform: "translateY(-64px)" },
    ]);
    expect(slide.options.duration).toBe(550);
    expect(channelSlide(32, 2, true).options.duration).toBe(0);
  });

  it("holds each page, fades it out and the next in, 6 steps of 0.45 s each way", () => {
    const pages = [
      { start: 0, hold: 5 },
      { start: 247, hold: 7 },
    ];
    const { keyframes, options } = channelPages(pages, 2);
    const total = 5 + FADE_S + FADE_S + 7 + FADE_S;
    expect(options.duration).toBeCloseTo(total * 1000);
    const at = (t: number) => t / total;
    const want = [
      { t: 0, transform: "translateX(0px)", opacity: 1 },
      { t: 5, transform: "translateX(0px)", opacity: 1, easing: "steps(6, start)" },
      { t: 5 + FADE_S, transform: "translateX(0px)", opacity: 0 },
      // While it's dark the tape moves on a page.
      { t: 5 + FADE_S, transform: "translateX(-494px)", opacity: 0, easing: "steps(6, start)" },
      { t: 5 + 2 * FADE_S, transform: "translateX(-494px)", opacity: 1 },
      {
        t: 12 + 2 * FADE_S,
        transform: "translateX(-494px)",
        opacity: 1,
        easing: "steps(6, start)",
      },
      // The last page fades out; then the channel ends.
      { t: total, transform: "translateX(-494px)", opacity: 0 },
    ];
    expect(keyframes).toHaveLength(want.length);
    want.forEach(({ t, ...props }, i) => {
      expect(keyframes[i]).toMatchObject(props);
      expect(keyframes[i]?.offset).toBeCloseTo(at(t));
      if (!props.easing) expect(keyframes[i]?.easing).toBeUndefined();
    });
  });

  it("changes pages with a cut and never fades with reduced motion", () => {
    const pages = [
      { start: 0, hold: 5 },
      { start: 247, hold: 6 },
    ];
    const { keyframes, options } = channelPages(pages, 2, true);
    expect(options.duration).toBe(11_000);
    expect(keyframes.every((k) => k.opacity === 1 && k.easing === undefined)).toBe(true);
    expect(keyframes.map((k) => [k.offset, k.transform])).toEqual([
      [0, "translateX(0px)"],
      [5 / 11, "translateX(0px)"],
      [5 / 11, "translateX(-494px)"],
      [1, "translateX(-494px)"],
    ]);
  });

  it("travels until the tape's end reaches the right edge, never past it", () => {
    expect(scrollTravel(500, 289)).toBe(211);
    expect(scrollTravel(200, 289)).toBe(0);
  });
});

describe("live dots on the tape (#239)", () => {
  it("places each live card's dot on the tape, centered or not, and none for others", () => {
    const channel: Channel = {
      key: "nfl",
      label: "NFL",
      short: "NFL",
      color: [255, 70, 60],
      items: [NFL_LIVE, NCAAF_FINAL, NHL_LIVE],
    };
    for (const rows of [16, 32] as const) {
      for (const width of [100, 2000]) {
        const tape = layoutTape(channel, { rows, ladder, now: SAMPLE_NOW, width });
        if (!tape) throw new Error("no tape");
        expect(tape.pulses).toHaveLength(2);
        for (const p of tape.pulses)
          for (let y = p.y; y < p.y + p.height; y++)
            for (let x = p.x; x < p.x + p.width; x++)
              expect(tape.fb.get(x, y), `${rows} ${width} ${x},${y}`).toEqual([...COLORS.down]);
      }
    }
    const final = { ...channel, items: [NCAAF_FINAL] };
    expect(layoutTape(final, { rows: 32, ladder, now: SAMPLE_NOW, width: 300 })?.pulses).toEqual(
      [],
    );
  });

  it("pulses down and back up in whole steps, forever, starting at full brightness", () => {
    const { keyframes, options } = livePulse();
    expect(options).toEqual({ duration: PULSE_S * 1000, iterations: Number.POSITIVE_INFINITY });
    expect(keyframes.map((k) => k.opacity)).toEqual([0, 1, 0]);
    expect(keyframes.slice(0, 2).map((k) => k.easing)).toEqual([
      `steps(${PULSE_LEVELS})`,
      `steps(${PULSE_LEVELS})`,
    ]);
  });
});
