import { describe, expect, it } from "vitest";
import newsBreakingRef from "../../../../docs/design-refs/cards/news-breaking.png?inline";
import newsBusinessRef from "../../../../docs/design-refs/cards/news-business.png?inline";
import page16a from "../../../../docs/design-refs/cards/news-page-16-1.png?inline";
import page16b from "../../../../docs/design-refs/cards/news-page-16-2.png?inline";
import page16c from "../../../../docs/design-refs/cards/news-page-16-3.png?inline";
import page32a from "../../../../docs/design-refs/cards/news-page-32-1.png?inline";
import page32b from "../../../../docs/design-refs/cards/news-page-32-2.png?inline";
import page32c from "../../../../docs/design-refs/cards/news-page-32-3.png?inline";
import newsPoliticsRef from "../../../../docs/design-refs/cards/news-politics.png?inline";
import newsSportsRef from "../../../../docs/design-refs/cards/news-sports.png?inline";
import newsTechRef from "../../../../docs/design-refs/cards/news-tech.png?inline";
import newsWorldRef from "../../../../docs/design-refs/cards/news-world.png?inline";
import clockRef from "../../../../docs/design-refs/cards/world-clock.png?inline";
import { Framebuffer } from "../led/framebuffer";
import { CATEGORY_COLORS, COLORS } from "../led/palette";
import { measureType } from "../led/type";
import { decodePng, mismatches } from "../testing/png";
import {
  BREAKING_PAGE,
  clockSpecimen,
  headlineSpecimen,
  LADDER as ladder,
  SAMPLE_CLOCKS,
  SAMPLE_HEADLINES,
  SAMPLE_NOW,
} from "../testing/specimens";
import type { TickerItem } from "../types";
import {
  type CardContext,
  clockFace,
  fitHeadline,
  layoutCard,
  newsBlock,
  newsPage,
  newsPageCard,
  pageHold,
} from "./cards";

const ctx = (rows: 16 | 32, width = 256): CardContext => ({
  rows,
  ladder,
  now: SAMPLE_NOW,
  width,
});
const base = { source: "test", updatedAt: 0 } as const;
const headline = (title: string, more: object = {}): TickerItem => ({
  ...base,
  id: "h",
  kind: "headline",
  feed: "AP",
  title,
  ...more,
});

describe("clock card", () => {
  it("sets the time like a board: 8:04P, 20:04, seconds, the day", () => {
    const tokyo = { tz: "Asia/Tokyo", hour12: true };
    expect(clockFace(tokyo, SAMPLE_NOW)).toEqual({ time: "8:04P", day: "SUN" });
    expect(clockFace({ ...tokyo, hour12: false }, SAMPLE_NOW).time).toBe("20:04");
    expect(clockFace({ ...tokyo, seconds: true }, SAMPLE_NOW).time).toBe("8:04:00P");
    expect(clockFace({ tz: "America/New_York", hour12: true }, SAMPLE_NOW).time).toBe("6:04A");
  });

  it("draws dashes and no day for a time zone it doesn't know", () => {
    expect(clockFace({ tz: "Mars/Olympus", hour12: true }, SAMPLE_NOW)).toEqual({
      time: "--:--",
      day: "",
    });
    const card = layoutCard(
      { ...base, id: "c", kind: "clock", label: "", tz: "x", hour12: true },
      ctx(32),
    );
    expect(card?.width).toBe(measureType("--:--", ladder.big) + 2);
  });

  it("matches world-clock.png, LED for LED", async () => {
    const fb = new Framebuffer(32, 32);
    clockSpecimen(fb, 0);
    expect(mismatches(fb, await decodePng(clockRef))).toEqual([]);
  });

  it("is as wide as its widest line plus a LED each side on 32 rows", () => {
    const card = layoutCard(SAMPLE_CLOCKS[0] as TickerItem, ctx(32));
    expect(card?.width).toBe(measureType("NEW YORK", ladder.body) + 2);
  });

  it("is one line on 16 rows: city in Body, then the time in Title", () => {
    const card = layoutCard(SAMPLE_CLOCKS[3] as TickerItem, ctx(16));
    const city = measureType("TOKYO", ladder.body);
    // 1 LED of padding, 3 after the city, 3 after the time, then the padding again.
    expect(card?.width).toBe(1 + city + 3 + measureType("8:04P", ladder.title) + 3 + 1);
    const fb = new Framebuffer(card?.width ?? 0, 16);
    card?.draw(fb, 0);
    // Nothing lit in the first column or below the Title line (rows 3 to 12).
    for (let y = 0; y < 16; y++) expect(fb.isLit(0, y)).toBe(false);
    for (let y = 13; y < 16; y++) {
      for (let x = 0; x < fb.cols; x++) expect(fb.isLit(x, y)).toBe(false);
    }
  });

  it("caps and uppercases an untrusted label", () => {
    const long = layoutCard(
      { ...(SAMPLE_CLOCKS[0] as TickerItem), label: "x".repeat(500) } as TickerItem,
      ctx(32),
    );
    expect(long?.width).toBe(measureType("X".repeat(16), ladder.body) + 2);
  });
});

describe("headline page", () => {
  it("fills the width it's given", () => {
    expect(layoutCard(headline("Hi"), ctx(32, 300))?.width).toBe(300);
  });

  it("maps categories to tag colors: TOP and unknown use the default orange", () => {
    expect(newsPage(headline("x", { category: "world" }) as never).color).toBe(
      CATEGORY_COLORS.world,
    );
    expect(newsPage(headline("x", { category: "top" }) as never)).toMatchObject({
      category: "TOP",
      color: COLORS.sourceTag,
    });
    expect(newsPage(headline("x", { category: "unknown" }) as never)).toMatchObject({
      category: "",
      color: COLORS.sourceTag,
    });
    expect(newsPage(headline("x") as never).category).toBe("");
  });

  it("sets a short headline in one line of 10x20 on 32 rows, 9x15B on 16", () => {
    const short = "EU LEADERS AGREE"; // 16 letters: 160 LEDs in 10x20, 144 in 9x15B
    expect(fitHeadline(short, 400, 32, ladder)).toEqual({
      type: ladder.headlineXl,
      lines: [short],
      ys: [6],
    });
    expect(fitHeadline(short, 400, 16, ladder)).toEqual({
      type: ladder.headlineL,
      lines: [short],
      ys: [1],
    });
  });

  it("steps down the bold rungs on 32 rows: 9x15B in 1 then 2 lines, 7x13B, bold Body", () => {
    const short = "EU LEADERS AGREE";
    expect(fitHeadline(short, 150, 32, ladder)).toMatchObject({
      type: ladder.headlineL,
      ys: [9],
    });
    const medium = "EU LEADERS AGREE ON NEW ENERGY PACKAGE"; // 38 letters
    expect(fitHeadline(medium, 200, 32, ladder)).toEqual({
      type: ladder.headlineL,
      lines: ["EU LEADERS AGREE ON", "NEW ENERGY PACKAGE"],
      ys: [1, 16],
    });
    // 19 letters a line: too wide for 9x15B (171), fits 7x13B (133), then bold Body (114).
    expect(fitHeadline(medium, 140, 32, ladder)).toMatchObject({
      type: ladder.headlineM,
      ys: [3, 16],
    });
    const bold = fitHeadline(medium, 120, 32, ladder);
    expect(bold).toMatchObject({ type: { font: ladder.body.font, style: { bold: true } } });
    expect(bold.ys).toEqual([8, 18]); // two lines, centred
  });

  it("goes to bold Body, then thin Body, only when the 13-row rungs don't fit", () => {
    const long = (SAMPLE_HEADLINES[0]?.title ?? "").toUpperCase(); // 86 letters
    const bold = fitHeadline(long, 200, 32, ladder);
    expect(bold.type.font).toBe(ladder.body.font);
    expect(bold.type.style).toEqual({ bold: true });
    expect(bold.ys).toEqual([2, 12, 22]);
    expect(bold.lines.join(" ")).toBe(long);
    for (const line of bold.lines) expect(measureType(line, bold.type)).toBeLessThanOrEqual(200);
    expect(fitHeadline(long, 160, 32, ladder).type).toBe(ladder.body);
  });

  it("steps down on 16 rows: 7x13B, then 2 lines of bold Body", () => {
    const medium = "EU LEADERS AGREE ON NEW ENERGY PACKAGE"; // 38 letters
    expect(fitHeadline(medium, 300, 16, ladder)).toMatchObject({
      type: ladder.headlineM,
      ys: [2],
    });
    const bold = fitHeadline(medium, 200, 16, ladder);
    expect(bold.type.style).toEqual({ bold: true });
    expect(bold.ys).toEqual([1, 9]);
  });

  it("keeps every line of every rung inside the board", () => {
    const titles = SAMPLE_HEADLINES.map((h) => h.title.toUpperCase());
    for (const rows of [16, 32] as const) {
      for (let max = 20; max <= 600; max += 7) {
        for (const title of titles) {
          const fit = fitHeadline(title, max, rows, ladder);
          expect(fit.ys.length).toBeGreaterThanOrEqual(fit.lines.length);
          for (const y of fit.ys) {
            expect(y).toBeGreaterThanOrEqual(0);
            expect(y + fit.type.rows).toBeLessThanOrEqual(rows);
          }
        }
      }
    }
  });

  it("skips a rung whose font lacks a letter of the headline", () => {
    // 10 letters: too wide for 9x15B in 80 LEDs, a fit for 7x13B, which has no U+2025 (..).
    expect(fitHeadline("EEEEEEEEE.", 80, 16, ladder).type).toBe(ladder.headlineM);
    const fit = fitHeadline("EEEEEEEEE\u2025", 80, 16, ladder);
    expect(fit.type.style).toEqual({ bold: true });
    expect(fit.type.font).toBe(ladder.body.font);
    // No rung on 16 rows has U+0400: the bold rung that fits sets it, as before.
    expect(fitHeadline("EEEEEEEEE\u0400", 80, 16, ladder).type).toBe(ladder.headlineM);
  });

  it("ends with ... in the smallest rung only when nothing fits", () => {
    const title = "WORD ".repeat(60).trim();
    for (const rows of [16, 32] as const) {
      const fit = fitHeadline(title, 120, rows, ladder);
      expect(fit.type).toBe(ladder.small);
      expect(fit.lines).toHaveLength(rows === 32 ? 4 : 2);
      expect(fit.lines.at(-1)?.endsWith("...")).toBe(true);
      for (const line of fit.lines)
        expect(measureType(line, ladder.small)).toBeLessThanOrEqual(120);
    }
  });

  it("breaks a word wider than the page instead of overflowing", () => {
    const fit = fitHeadline("A".repeat(80), 60, 32, ladder);
    for (const line of fit.lines) expect(measureType(line, fit.type)).toBeLessThanOrEqual(60);
    expect(fit.lines.at(-1)?.endsWith("...")).toBe(true);
    // Broken but complete: no ellipsis.
    const whole = fitHeadline("A".repeat(20), 30, 32, ladder);
    expect(whole.lines.join("")).toBe("A".repeat(20));
  });

  it("draws only its tag block when the page is too narrow for any headline", () => {
    // The BREAKING block is 33 LEDs wide; the headline would start 5 after it.
    const fb = new Framebuffer(60, 32);
    newsPageCard(BREAKING_PAGE, 40, 32, ladder).draw(fb, 0);
    for (let y = 0; y < 32; y++) {
      for (let x = 33; x < 60; x++) expect(fb.isLit(x, y)).toBe(false);
    }
  });

  it("caps an untrusted headline before measuring it", () => {
    expect(newsPage(headline("y".repeat(10_000)) as never).title).toHaveLength(160);
  });
});

describe("matches the news pictures' left block, LED for LED", () => {
  const cases: [name: string, ref: string, cols: number, rows: 16 | 32, i: number][] = [
    ["news-page-32-1 (breaking)", page32a, 256, 32, -1],
    ["news-page-32-2", page32b, 256, 32, 0],
    ["news-page-32-3", page32c, 256, 32, 1],
    ["news-page-16-1", page16a, 256, 16, -1],
    ["news-page-16-2", page16b, 256, 16, 0],
    ["news-page-16-3", page16c, 256, 16, 1],
    ["news-breaking", newsBreakingRef, 190, 32, -1],
    ["news-politics", newsPoliticsRef, 190, 32, 0],
    ["news-world", newsWorldRef, 190, 32, 1],
    ["news-business", newsBusinessRef, 190, 32, 2],
    ["news-tech", newsTechRef, 190, 32, 3],
    ["news-sports", newsSportsRef, 190, 32, 4],
  ];
  // The headline area is left out: the pictures show the thinner ladder from before #205.
  it.each(cases)("%s", async (_, ref, cols, rows, i) => {
    const fb = new Framebuffer(cols, rows);
    headlineSpecimen(fb, rows, i);
    const item = SAMPLE_HEADLINES[i];
    const block = newsBlock(item ? newsPage(item) : BREAKING_PAGE, ladder);
    expect(mismatches(fb, await decodePng(ref), [[block, 0, cols - block, rows]])).toEqual([]);
  });
});

describe("page hold", () => {
  it("is 5 s, plus 1 s per whole 40 characters, at most 9 s", () => {
    expect(pageHold("")).toBe(5);
    expect(pageHold("x".repeat(39))).toBe(5);
    expect(pageHold("x".repeat(40))).toBe(6);
    expect(pageHold("x".repeat(119))).toBe(7);
    expect(pageHold("x".repeat(160))).toBe(9);
    expect(pageHold("x".repeat(1000))).toBe(9);
  });

  it("is set on a headline page from its capped title, and on no other card", () => {
    const ctx = { rows: 32, ladder, now: SAMPLE_NOW, width: 300 } as const;
    const headline = SAMPLE_HEADLINES[0] as TickerItem & { kind: "headline" };
    expect(layoutCard(headline, ctx)?.hold).toBe(pageHold(headline.title));
    expect(layoutCard({ ...headline, title: "x ".repeat(500) }, ctx)?.hold).toBe(9);
    expect(layoutCard(SAMPLE_CLOCKS[0] as TickerItem, ctx)?.hold).toBeUndefined();
  });
});

describe("layoutCard", () => {
  it("has no card yet for text, and skips unknown kinds", () => {
    const other = [
      { ...base, id: "t", kind: "text", text: "hi" },
      { ...base, id: "u", kind: "toString" },
      { ...base, id: "v", kind: "constructor" },
    ] as unknown as TickerItem[];
    for (const item of other) expect(layoutCard(item, ctx(32))).toBeUndefined();
  });

  it("draws at the y it's given, for shelves on the 64-row board", () => {
    const fb = new Framebuffer(40, 64);
    layoutCard(SAMPLE_CLOCKS[3] as TickerItem, ctx(32))?.draw(fb, 0, 32);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 40; x++) expect(fb.isLit(x, y)).toBe(false);
    }
    const lit = (x: number) => [...Array(32).keys()].some((y) => fb.isLit(x, 32 + y));
    expect([...Array(40).keys()].some(lit)).toBe(true);
  });
});
