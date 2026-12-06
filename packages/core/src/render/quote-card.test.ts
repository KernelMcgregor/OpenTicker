import { describe, expect, it } from "vitest";
import cryptoRef from "../../../../docs/design-refs/cards/crypto.png?inline";
import stockRef from "../../../../docs/design-refs/cards/stock.png?inline";
import { Framebuffer, type Rgb } from "../led/framebuffer";
import type { LedImage } from "../led/image";
import { COLORS } from "../led/palette";
import { ARROWS } from "../led/sprites";
import { drawPrice, drawType, measurePrice, measureType, type Type } from "../led/type";
import { decodePng, mismatches } from "../testing/png";
import {
  AAPL,
  BARE_STOCK,
  BTC,
  FLAT_STOCK,
  MSFT_DOWN,
  type QuoteItem,
  SAMPLE_COINS,
  WIDE_STOCK,
} from "../testing/quotes";
import { LADDER as ladder, SAMPLE_NOW } from "../testing/specimens";
import {
  type CardContext,
  changeText,
  layoutCard,
  marketCapText,
  quoteCard,
  quotePrice,
} from "./cards";

const ctx = (rows: 16 | 32, more: Partial<CardContext> = {}): CardContext => ({
  rows,
  ladder,
  now: SAMPLE_NOW,
  width: 1024,
  ...more,
});

function drawn(item: QuoteItem, rows: 16 | 32, more: Partial<CardContext> = {}) {
  const card = quoteCard(item, ctx(rows, more));
  const fb = new Framebuffer(card.width, rows);
  card.draw(fb, 0);
  return { card, fb };
}

/** `s` drawn alone in `type` at (`x`, `y`), on a board like `fb`. */
function alone(fb: Framebuffer, x: number, y: number, s: string, type: Type, color: Rgb) {
  const out = new Framebuffer(fb.cols, fb.rows);
  drawType(out, x, y, s, type, color);
  return out;
}

/** Whether every LED `expected` lights is lit in `fb` in the same color. */
function contains(fb: Framebuffer, expected: Framebuffer): boolean {
  for (let y = 0; y < expected.rows; y++)
    for (let x = 0; x < expected.cols; x++)
      if (expected.isLit(x, y) && String(fb.get(x, y)) !== String(expected.get(x, y))) return false;
  return true;
}

/** Whether anything in `color` is lit in the box. */
function anyIn(fb: Framebuffer, color: Rgb, x0 = 0, y0 = 0, w = fb.cols, h = fb.rows): boolean {
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) if (String(fb.get(x, y)) === String(color)) return true;
  return false;
}

const plainTitle: Type = { ...ladder.title, style: {} };

describe("quote values as the board sets them", () => {
  it("sets prices with cents, whole dollars past $10,000, four places under $1", () => {
    expect(quotePrice(232.63)).toBe("$232.63");
    expect(quotePrice(172.4)).toBe("$172.40");
    expect(quotePrice(3_618.2)).toBe("$3,618.20");
    expect(quotePrice(97_412)).toBe("$97,412");
    expect(quotePrice(712_345.67)).toBe("$712,346");
    expect(quotePrice(2.31)).toBe("$2.31");
    expect(quotePrice(0.4127)).toBe("$0.4127");
  });

  it("never draws a price it can't trust", () => {
    expect(quotePrice(Number.NaN)).toBe("$--");
    expect(quotePrice(Number.POSITIVE_INFINITY)).toBe("$--");
    expect(quotePrice(-3)).toBe("$--");
    // Too long to draw: left out, never cut to a different number.
    expect(quotePrice(1e10)).toBe("$--");
    expect(quotePrice(1e30)).toBe("$--");
    expect(quotePrice(999_999_999)).toBe("$999,999,999");
  });

  it("sets market caps to three figures with T, B, M or K", () => {
    expect(marketCapText(3.61e12)).toBe("$3.61T");
    expect(marketCapText(2.1e12)).toBe("$2.10T");
    expect(marketCapText(812.4e9)).toBe("$812B");
    expect(marketCapText(45.23e9)).toBe("$45.2B");
    expect(marketCapText(999.8e9)).toBe("$1.00T");
    expect(marketCapText(7.5e6)).toBe("$7.50M");
    expect(marketCapText(512)).toBe("$512");
  });

  it("leaves out a market cap the item doesn't have, rather than making one up", () => {
    expect(marketCapText(undefined)).toBe("");
    expect(marketCapText(Number.NaN)).toBe("");
    expect(marketCapText(0)).toBe("");
    expect(marketCapText(-5e9)).toBe("");
    // Past what three figures and T can say: left out, not cut.
    expect(marketCapText(1e18)).toBe("");
  });

  it("sets the change without its sign: the arrow and color say which way", () => {
    expect(changeText(1.73)).toEqual({ text: "1.73%", way: "up" });
    expect(changeText(-0.42)).toEqual({ text: "0.42%", way: "down" });
    expect(changeText(0)).toEqual({ text: "0.00%", way: "flat" });
    // Rounds to nothing: no arrow for a move the board can't show.
    expect(changeText(-0.004)).toEqual({ text: "0.00%", way: "flat" });
    expect(changeText(Number.NaN)).toEqual({ text: "", way: "flat" });
    expect(changeText(9_999.99)).toEqual({ text: "9999.99%", way: "up" });
    expect(changeText(123_456.78)).toEqual({ text: "", way: "flat" });
  });
});

describe("the stock card (32 rows)", () => {
  it("matches stock.png LED for LED, the logo box aside", async () => {
    const { card, fb } = drawn(AAPL, 32);
    expect(card.width).toBe(115);
    // The lettermark tile stands where the reference's placeholder logo is.
    expect(mismatches(fb, await decodePng(stockRef), [[17, 4, 24, 24]])).toEqual([]);
  });

  it("draws a fall in red with the down arrow sprite", () => {
    const { fb } = drawn(MSFT_DOWN, 32);
    const p = 45;
    const arrow = new Framebuffer(fb.cols, 32);
    arrow.set(p, 12, COLORS.down);
    arrow.set(p + 4, 12, COLORS.down);
    arrow.set(p + 2, 14, COLORS.down);
    expect(contains(fb, arrow)).toBe(true);
    expect(fb.isLit(p + 2, 12 - 1)).toBe(false);
    expect(contains(fb, alone(fb, p + 7, 10, "0.42%", ladder.body, COLORS.down))).toBe(true);
    expect(anyIn(fb, COLORS.up)).toBe(false);
    expect(ARROWS.down.height).toBe(3);
  });

  it("puts the price in Big cyan at row 17 with the small, top-aligned $", () => {
    const { fb } = drawn(MSFT_DOWN, 32);
    const price = new Framebuffer(fb.cols, 32);
    drawPrice(price, 45, 17, "$426.19", ladder, COLORS.price);
    expect(contains(fb, price)).toBe(true);
  });

  it("leaves the market cap's space empty when the item has none", () => {
    const { card, fb } = drawn(BARE_STOCK, 32);
    expect(anyIn(fb, COLORS.secondary)).toBe(false);
    // No rank either: the logo starts the card.
    expect(contains(fb, alone(fb, 29, 1, "$SPY", ladder.title, COLORS.text))).toBe(true);
    expect(card.width).toBe(29 + measurePrice("$604.12", ladder) + 1);
  });

  it("draws no arrow and a muted change when the price hasn't moved", () => {
    const { fb } = drawn(FLAT_STOCK, 32);
    expect(anyIn(fb, COLORS.up)).toBe(false);
    expect(anyIn(fb, COLORS.down)).toBe(false);
    expect(contains(fb, alone(fb, 45, 10, "0.00%", ladder.body, COLORS.muted))).toBe(true);
  });

  it("widens the rank box for a two-digit rank and pushes the rest along", () => {
    const { fb } = drawn(WIDE_STOCK, 32);
    const w = measureType("12", ladder.title) + 5;
    expect(w).toBeGreaterThan(12);
    expect(fb.get(1, 9)).toEqual(COLORS.text);
    expect(fb.get(w, 9 + 14)).toEqual(COLORS.text);
    expect(fb.isLit(w + 1, 9)).toBe(false);
    const p = 1 + w + 4 + 28;
    expect(contains(fb, alone(fb, p, 1, "$BRK.A", ladder.title, COLORS.text))).toBe(true);
  });

  it.each([0, -1, 100, 2.5])("draws no rank box for a rank of %s", (rank) => {
    const { fb } = drawn({ ...AAPL, rank }, 32);
    // The logo starts the card, so the text starts at 1 + 24 + 4.
    expect(contains(fb, alone(fb, 29, 1, "$AAPL", ladder.title, COLORS.text))).toBe(true);
  });

  it("caps and uppercases source text: symbol and name", () => {
    const long = { ...BTC, symbol: "abcdefghijklmnop", name: "a very long coin name indeed" };
    const { fb } = drawn(long, 32);
    expect(contains(fb, alone(fb, 29, 1, "$ABCDEFGH", ladder.title, COLORS.text))).toBe(true);
    const at = 29 + measureType("$ABCDEFGH", ladder.title) + 4;
    expect(contains(fb, alone(fb, at, 4, "A VERY LONG ", ladder.small, COLORS.muted))).toBe(true);
    expect(fb.isLit(at + measureType("A VERY LONG C", ladder.small) - 2, 6)).toBe(false);
  });

  it("marks the price for a flash: its box and what it shows", () => {
    const { card } = drawn(AAPL, 32);
    expect(card.flashes).toEqual([
      { x: 45, y: 17, width: measurePrice("$232.63", ladder), height: 14, value: "$232.63" },
    ]);
  });
});

describe("the crypto card (32 rows)", () => {
  it("matches crypto.png LED for LED, the logo box aside", async () => {
    const { card, fb } = drawn(BTC, 32);
    expect(card.width).toBe(90);
    expect(mismatches(fb, await decodePng(cryptoRef), [[1, 4, 24, 24]])).toEqual([]);
  });

  it("never draws a rank box, even when the item has a rank", () => {
    const { fb } = drawn({ ...BTC, rank: 3 }, 32);
    expect(contains(fb, alone(fb, 29, 1, "$BTC", ladder.title, COLORS.text))).toBe(true);
  });

  it("puts 24H after a fall too", () => {
    const sol = SAMPLE_COINS[2] as QuoteItem;
    const { fb } = drawn(sol, 32);
    const at = 29 + 7 + measureType("3.80%", ladder.body) + 3;
    expect(contains(fb, alone(fb, at, 11, "24H", ladder.small, COLORS.muted))).toBe(true);
  });
});

describe("the one-line quote (16 rows)", () => {
  it("lays out logo, symbol, price, arrow and change on one line (`inlineItem()`)", () => {
    const { card, fb } = drawn(AAPL, 16);
    let p = 1 + 14 + 3;
    expect(contains(fb, alone(fb, p, 3, "AAPL", ladder.title, COLORS.text))).toBe(true);
    p += measureType("AAPL", ladder.title) + 3;
    expect(contains(fb, alone(fb, p, 3, "$232.63", plainTitle, COLORS.price))).toBe(true);
    expect(card.flashes).toEqual([
      { x: p, y: 3, width: measureType("$232.63", plainTitle), height: 10, value: "$232.63" },
    ]);
    p += measureType("$232.63", plainTitle) + 3;
    expect(fb.get(p + 2, 6)).toEqual(COLORS.up);
    expect(fb.get(p, 8)).toEqual(COLORS.up);
    p += 7;
    expect(contains(fb, alone(fb, p, 4, "1.73%", ladder.body, COLORS.up))).toBe(true);
    expect(card.width).toBe(p + measureType("1.73%", ladder.body) + 3 + 1);
  });

  it("is the same for a coin: no name or 24H on the one-line card", () => {
    const { fb } = drawn(BTC, 16);
    expect(anyIn(fb, COLORS.muted, 0, 0, fb.cols, 16)).toBe(false);
  });

  it("ends after the price when there's no change to show", () => {
    const { card } = drawn({ ...AAPL, changePct: Number.NaN }, 16);
    const price = measureType("$232.63", plainTitle);
    expect(card.width).toBe(18 + measureType("AAPL", ladder.title) + 3 + price + 3 + 1);
  });

  it("draws an unchanged quote's change muted, with no arrow", () => {
    const { fb } = drawn(FLAT_STOCK, 16);
    expect(anyIn(fb, COLORS.up)).toBe(false);
    expect(anyIn(fb, COLORS.down)).toBe(false);
    expect(anyIn(fb, COLORS.muted)).toBe(true);
  });
});

describe("quote logos", () => {
  const red: Rgb = [255, 0, 0];
  const image = (size: number): LedImage => ({
    width: size,
    height: size,
    data: new Uint8ClampedArray(size * size * 4).map((_, i) =>
      i % 4 === 0 || i % 4 === 3 ? 255 : 0,
    ),
    mask: new Uint8Array(size * size).fill(1),
  });

  it.each([
    [32, 24, 1],
    [16, 14, 1],
  ] as const)("on %s rows: a logo URL's art in its %s-LED box", (rows, size, x) => {
    const asked: [string, string, number][] = [];
    const logo = (source: string, url: string, n: number) => {
      asked.push([source, url, n]);
      return image(n);
    };
    const item = { ...BTC, logo: "https://cdn.jsdelivr.net/btc.png" };
    const { fb } = drawn(item, rows, { logo });
    expect(asked).toEqual([["sample", "https://cdn.jsdelivr.net/btc.png", size]]);
    expect(fb.get(x, rows === 32 ? 4 : 1)).toEqual(red);
    expect(fb.get(x + size - 1, (rows === 32 ? 4 : 1) + size - 1)).toEqual(red);
  });

  it("asks for nothing but http(s) URLs: a logo key waits for #216, a placeholder meanwhile", () => {
    const asked: string[] = [];
    const logo = (_: string, url: string) => {
      asked.push(url);
      return null;
    };
    for (const key of ["aapl", "javascript:alert(1)", "file:///etc/passwd"]) {
      const { fb } = drawn({ ...AAPL, logo: key }, 32, { logo });
      // The lettermark tile: a neutral square with its corners cut.
      expect(fb.isLit(17, 4)).toBe(false);
      expect(fb.isLit(18, 4)).toBe(true);
    }
    expect(asked).toEqual([]);
  });
});

describe("dispatch", () => {
  it("lays out a quote by its kind", () => {
    expect(layoutCard(AAPL, ctx(32))?.width).toBe(115);
  });
});
