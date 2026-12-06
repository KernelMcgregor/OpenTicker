import { describe, expect, it } from "vitest";
import matchupRef from "../../../../docs/design-refs/cards/matchup-live-football.png?inline";
import newsRef from "../../../../docs/design-refs/cards/news-page-32-1.png?inline";
import stockRef from "../../../../docs/design-refs/cards/stock.png?inline";
import clockRef from "../../../../docs/design-refs/cards/world-clock.png?inline";
import { decodePng, type Pixels } from "../testing/png";
import {
  clockSpecimen,
  LADDER as ladder,
  matchupSpecimen,
  newsSpecimen,
  stockSpecimen,
} from "../testing/specimens";
import { Framebuffer } from "./framebuffer";
import { COLORS } from "./palette";
import { measureText } from "./text";
import { drawPrice, drawType, measurePrice, measureType, TYPE_LADDER } from "./type";

const { text: WHITE, price: CYAN } = COLORS;

describe("the type ladder", () => {
  it("has the sizes docs/design.md lists", () => {
    const rows = Object.fromEntries(Object.entries(ladder).map(([role, t]) => [role, t.rows]));
    expect(rows).toEqual({ big: 14, title: 10, body: 7, small: 6, headline: 15 });
    expect(TYPE_LADDER.big).toEqual({ font: "5x7", style: { bold: true, tall: true } });
    expect(TYPE_LADDER.title).toEqual({ font: "6x10", style: { bold: true } });
  });

  it("never doubles width: Big is as wide as bold Body", () => {
    expect(measureType("8:44P", ladder.big)).toBe(
      measureText("8:44P", ladder.body.font, { bold: true }),
    );
  });

  it("keeps digits tabular in every size", () => {
    for (const type of Object.values(ladder)) {
      const widths = new Set([..."0123456789"].map((d) => measureType(d, type)));
      expect(widths.size).toBe(1);
    }
  });

  it("draws the width it measures", () => {
    const fb = new Framebuffer(200, 32);
    for (const type of Object.values(ladder)) {
      expect(drawType(fb, 0, 0, "BUF 27", type, WHITE)).toBe(measureType("BUF 27", type));
    }
    expect(drawPrice(fb, 0, 0, "$232.63", ladder, CYAN)).toBe(measurePrice("$232.63", ladder));
    expect(drawPrice(fb, 0, 0, "99.5", ladder, CYAN)).toBe(measureType("99.5", ladder.big));
  });

  it("sets a price's $ small and top-aligned with the digits, never scaled", () => {
    const fb = new Framebuffer(60, 14);
    drawPrice(fb, 0, 0, "$1", ladder, CYAN);
    const dollar = measureType("$", ladder.body);
    // The $ is Body (7 rows, drawn 1 row down), so nothing of it lies below row 8.
    for (let x = 0; x < dollar; x++) {
      for (let y = 8; y < 14; y++) expect(fb.isLit(x, y)).toBe(false);
    }
    // The digits start 1 LED after it, in Big.
    const digits = new Framebuffer(60, 14);
    drawType(digits, dollar + 1, 0, "1", ladder.big, CYAN);
    for (let x = dollar + 1; x < 60; x++) {
      for (let y = 0; y < 14; y++) expect(fb.isLit(x, y)).toBe(digits.isLit(x, y));
    }
  });
});

/**
 * The mockup's muted gray is (120, 120, 132); docs/design.md, the source of truth, says `#78788A`
 * (120, 120, 138). The code follows design.md; the mockup is to be brought in line (#213).
 */
const MOCKUP_MUTED = "120,120,132";

/** Every LED in `fb` against the pixel reference, outside `skip` (logos, which aren't ours yet). */
function mismatches(
  fb: Framebuffer,
  ref: Pixels,
  skip: readonly [x: number, y: number, w: number, h: number][] = [],
): string[] {
  expect([fb.cols, fb.rows]).toEqual([ref.width, ref.height]);
  const out: string[] = [];
  for (let y = 0; y < ref.height; y++) {
    for (let x = 0; x < ref.width; x++) {
      if (skip.some(([sx, sy, w, h]) => x >= sx && x < sx + w && y >= sy && y < sy + h)) continue;
      const pixel = ref.at(x, y).join();
      const want = pixel === MOCKUP_MUTED ? COLORS.muted.join() : pixel;
      const got = (fb.get(x, y) ?? [0, 0, 0]).join();
      if (want !== got) out.push(`(${x}, ${y}): want ${want}, got ${got}`);
    }
  }
  return out;
}

// The card text in docs/design-refs/cards/, drawn with the ladder at the mockup's positions
// (src/testing/specimens.ts). Proves the ladder and palette draw what the reference shows, LED for LED.
describe("matches the design pixel references", () => {
  const blank = (cols: number) => new Framebuffer(cols, 32);

  it("world clock: city in Body, time in Big, day in Small", async () => {
    const fb = blank(32);
    clockSpecimen(fb, 0);
    expect(mismatches(fb, await decodePng(clockRef))).toEqual([]);
  });

  it("stock: rank and symbol in Title, cap and change in Body, the arrow, the price", async () => {
    const fb = blank(115);
    stockSpecimen(fb, 0);
    // The lettermark tile stands in for a logo (#188).
    expect(mismatches(fb, await decodePng(stockRef), [[17, 4, 24, 24]])).toEqual([]);
  });

  it("live matchup: scores in Big, clock in Body, situation in Title, detail in Small", async () => {
    const fb = blank(95);
    matchupSpecimen(fb, 0);
    // Team discs stand in for logos (#188).
    expect(mismatches(fb, await decodePng(matchupRef), [[3, 1, 14, 30]])).toEqual([]);
  });

  it("news page: source tag in bold Body, category and age in Small, 3 lines of Body", async () => {
    const fb = blank(256);
    newsSpecimen(fb, 0);
    expect(mismatches(fb, await decodePng(newsRef))).toEqual([]);
  });
});
