import { describe, expect, it } from "vitest";
import { HttpError, type TickerItem } from "./index";
import {
  defineQuoteSource,
  INTERVAL_MS,
  isSymbol,
  MAX_SYMBOLS,
  MIN_GAP_MS,
  type Quote,
  type QuoteProvider,
  quoteItem,
  spread,
  watchlist,
} from "./stocks";
import { fakeContext } from "./testing";

const NOW = Date.UTC(2026, 11, 6, 23, 0);

const quote = (symbol: string, price = 110, previousClose = 100): Quote => ({
  symbol,
  price,
  previousClose,
  marketState: "closed",
});

/** A provider that answers from a table: a quote, `null` for an unknown symbol, or an error. */
function provider(answers: Record<string, Quote | null | HttpError>) {
  const asked: string[] = [];
  const p: QuoteProvider = {
    async quote(_http, symbol) {
      asked.push(symbol);
      const answer = answers[symbol];
      if (answer instanceof HttpError) throw answer;
      if (answer === undefined) throw new HttpError("status", "HTTP 500", 500);
      return answer;
    },
  };
  return { p, asked };
}

const symbolsOf = (items: readonly TickerItem[]) =>
  items.map((item) => (item.kind === "quote" ? item.symbol : item.kind));

describe("isSymbol and watchlist", () => {
  it("takes stock, index, ETF, coin, share-class, future and currency symbols", () => {
    for (const s of ["AAPL", "^GSPC", "SPY", "BTC-USD", "BRK.B", "GC=F", "EURUSD=X"]) {
      expect(isSymbol(s), s).toBe(true);
    }
  });

  it("refuses anything that could leave the URL path", () => {
    for (const s of ["", "aapl", "AA PL", "../X", "A/B", "A?B", "A#B", "A%2F", "X".repeat(21), 7]) {
      expect(isSymbol(s), String(s)).toBe(false);
    }
  });

  it("upper-cases, drops bad and repeated symbols, and keeps at most 20", () => {
    expect(watchlist({ symbols: ["aapl", " nvda ", "AAPL", "a/b", 3, "btc-usd"] })).toEqual([
      "AAPL",
      "NVDA",
      "BTC-USD",
    ]);
    const many = Array.from({ length: 30 }, (_, i) => `S${i}`);
    expect(watchlist({ symbols: many })).toHaveLength(MAX_SYMBOLS);
    expect(watchlist(undefined)).toEqual([]);
    expect(watchlist({ symbols: "AAPL" })).toEqual([]);
  });
});

describe("spread", () => {
  it("reads every symbol once per interval, a call at most every 15 s", () => {
    for (const n of [1, 2, 4, 8, 9, 17, 20]) {
      const { perCall, everyMs } = spread(n, INTERVAL_MS);
      expect(everyMs, `${n}`).toBeGreaterThanOrEqual(MIN_GAP_MS);
      const calls = Math.floor(INTERVAL_MS / everyMs);
      expect(calls * perCall, `${n}`).toBeGreaterThanOrEqual(n);
      // And no more refreshes than that needs: no symbol read twice in a pass.
      expect(Math.ceil(n / perCall) * everyMs, `${n}`).toBeLessThanOrEqual(INTERVAL_MS);
      expect(Math.floor(INTERVAL_MS / everyMs) * perCall, `${n}`).toBeLessThan(n + perCall);
    }
    // One request per call when the interval has room: four symbols over 2 min, one every 30 s.
    expect(spread(4, 120_000)).toEqual({ perCall: 1, everyMs: 30_000 });
    expect(spread(9, 120_000)).toEqual({ perCall: 2, everyMs: 24_000 });
    expect(spread(20, 120_000)).toEqual({ perCall: 3, everyMs: 17_142 });
    expect(spread(1, 30 * 60_000)).toEqual({ perCall: 1, everyMs: 30 * 60_000 });
  });
});

describe("quoteItem", () => {
  it("computes change and percent from price and previous close", () => {
    const item = quoteItem(
      { ...quote("AAPL", 345.87, 346.85), name: "Apple Inc.", decimals: 2 },
      { source: "s", rank: 1, now: NOW },
    );
    expect(item).toEqual({
      id: "quote:AAPL",
      source: "s",
      updatedAt: NOW,
      kind: "quote",
      symbol: "AAPL",
      price: 345.87,
      change: -0.98,
      changePct: -0.28,
      marketState: "closed",
      name: "Apple Inc.",
      rank: 1,
    });
  });

  it("rounds the change to the quote's decimals, and has no percent from a zero close", () => {
    const doge = quoteItem(
      { ...quote("DOGE-USD", 0.04888, 0.04450036), decimals: 5 },
      { source: "s", rank: 2, now: NOW },
    );
    expect(doge).toMatchObject({ change: 0.00438, changePct: 9.84 });
    const zero = quoteItem(quote("X", 1, 0), { source: "s", rank: 1, now: NOW });
    expect(zero).toMatchObject({ change: 1, changePct: 0 });
  });

  it("passes a URL, market cap, name and logo through only when the provider has them", () => {
    const item = quoteItem(
      {
        ...quote("SPY"),
        url: "https://example.com/q/SPY",
        marketCap: 5e11,
        logo: "https://example.com/SPY.png",
      },
      { source: "s", rank: 1, now: NOW },
    );
    expect(item).toMatchObject({
      url: "https://example.com/q/SPY",
      marketCap: 5e11,
      logo: "https://example.com/SPY.png",
    });
    const bare = quoteItem(quote("SPY"), { source: "s", rank: 1, now: NOW });
    expect(bare).not.toHaveProperty("name");
    expect(bare).not.toHaveProperty("logo");
  });
});

describe("defineQuoteSource", () => {
  it("reads every symbol on the first refresh, in watchlist order, ranked", async () => {
    const { p, asked } = provider({ SPY: quote("SPY"), AAPL: quote("AAPL"), NVDA: quote("NVDA") });
    const source = defineQuoteSource({ id: "s", provider: p });
    const { items, nextRefreshMs } = await source.fetch(fakeContext({ now: NOW }), {
      symbols: ["SPY", "AAPL", "NVDA"],
    });
    expect(asked).toEqual(["SPY", "AAPL", "NVDA"]);
    expect(symbolsOf(items)).toEqual(["SPY", "AAPL", "NVDA"]);
    expect(items.map((i) => (i.kind === "quote" ? i.rank : 0))).toEqual([1, 2, 3]);
    expect(nextRefreshMs).toBe(spread(3, INTERVAL_MS).everyMs);
  });

  it("then reads one batch a refresh in turn, and still returns the whole watchlist", async () => {
    const { p, asked } = provider({ A: quote("A"), B: quote("B"), C: quote("C"), D: quote("D") });
    const source = defineQuoteSource({ id: "s", provider: p });
    const config = { symbols: ["A", "B", "C", "D"] };
    await source.fetch(fakeContext({ now: NOW }), config);
    asked.length = 0;
    for (let i = 0; i < 5; i++) {
      const { items } = await source.fetch(fakeContext({ now: NOW + i }), config);
      expect(symbolsOf(items)).toEqual(["A", "B", "C", "D"]);
    }
    expect(asked).toEqual(["A", "B", "C", "D", "A"]);
  });

  it("reads a newly added symbol at once and forgets a removed one", async () => {
    const { p, asked } = provider({ A: quote("A"), B: quote("B"), C: quote("C") });
    const source = defineQuoteSource({ id: "s", provider: p });
    await source.fetch(fakeContext({ now: NOW }), { symbols: ["A", "B"] });
    asked.length = 0;
    const { items } = await source.fetch(fakeContext({ now: NOW }), { symbols: ["C", "A"] });
    expect(asked).toEqual(["C"]);
    expect(symbolsOf(items)).toEqual(["C", "A"]);
  });

  it("drops an unknown symbol with a warning and doesn't ask for it every refresh", async () => {
    const { p, asked } = provider({ A: quote("A"), NOPE: null });
    const source = defineQuoteSource({ id: "s", provider: p });
    const ctx = fakeContext({ now: NOW });
    const { items } = await source.fetch(ctx, { symbols: ["A", "NOPE"] });
    expect(symbolsOf(items)).toEqual(["A"]);
    expect(ctx.warnings).toEqual(["NOPE: no quote"]);
    asked.length = 0;
    await source.fetch(fakeContext({ now: NOW }), { symbols: ["A", "NOPE"] });
    expect(asked).toHaveLength(1);
  });

  it("keeps a symbol's last quote when the provider stops finding it", async () => {
    const answers: Record<string, Quote | null | HttpError> = { A: quote("A") };
    const { p } = provider(answers);
    const source = defineQuoteSource({ id: "s", provider: p });
    await source.fetch(fakeContext({ now: NOW }), { symbols: ["A"] });
    answers.A = null;
    const ctx = fakeContext({ now: NOW + 60_000 });
    const { items } = await source.fetch(ctx, { symbols: ["A"] });
    expect(items).toMatchObject([{ symbol: "A", updatedAt: NOW }]);
    expect(ctx.warnings).toEqual(["A: no quote"]);
  });

  it("keeps a symbol's last quote, and its time, while it fails", async () => {
    const answers: Record<string, Quote | null | HttpError> = { A: quote("A"), B: quote("B") };
    const { p } = provider(answers);
    const source = defineQuoteSource({ id: "s", provider: p });
    await source.fetch(fakeContext({ now: NOW }), { symbols: ["A", "B"] });
    answers.A = new HttpError("status", "HTTP 503", 503);
    answers.B = quote("B", 120);
    const ctx = fakeContext({ now: NOW + 60_000 });
    // Two symbols over the interval: one each refresh. A fails, then B is read.
    await expect(source.fetch(ctx, { symbols: ["A", "B"] })).rejects.toThrow("HTTP 503");
    const { items } = await source.fetch(ctx, { symbols: ["A", "B"] });
    expect(items).toMatchObject([
      { symbol: "A", price: 110, updatedAt: NOW },
      { symbol: "B", price: 120, updatedAt: NOW + 60_000 },
    ]);
  });

  it("doesn't let a symbol that never answers hold up the others", async () => {
    const { p, asked } = provider({ A: quote("A"), B: quote("B"), C: quote("C") });
    const source = defineQuoteSource({ id: "s", provider: p });
    const config = { symbols: ["A", "B", "C", "DOWN"] };
    await source.fetch(fakeContext({ now: NOW }), config);
    asked.length = 0;
    for (let i = 0; i < 4; i++)
      await source.fetch(fakeContext({ now: NOW }), config).catch(() => {});
    expect(asked).toEqual(["A", "B", "C", "DOWN"]);
  });

  it("fails the refresh on a 429, so the core backs off", async () => {
    const limited = new HttpError("rate-limited", "slow down", 429, 60_000);
    const { p } = provider({ A: quote("A"), B: limited });
    const source = defineQuoteSource({ id: "s", provider: p });
    await expect(source.fetch(fakeContext({ now: NOW }), { symbols: ["A", "B"] })).rejects.toBe(
      limited,
    );
  });

  it("returns a failing symbol's warning but the rest of the batch", async () => {
    const { p } = provider({ A: quote("A"), B: new HttpError("status", "HTTP 502", 502) });
    const source = defineQuoteSource({ id: "s", provider: p });
    const ctx = fakeContext({ now: NOW });
    const { items } = await source.fetch(ctx, { symbols: ["A", "B"] });
    expect(symbolsOf(items)).toEqual(["A"]);
    expect(ctx.warnings).toEqual(["B: status"]);
  });

  it("asks for nothing with an empty or invalid watchlist", async () => {
    const { p, asked } = provider({});
    const source = defineQuoteSource({ id: "s", provider: p });
    expect(await source.fetch(fakeContext(), { symbols: [] })).toEqual({ items: [] });
    expect(await source.fetch(fakeContext(), undefined as never)).toEqual({ items: [] });
    expect(asked).toEqual([]);
  });

  it("keeps each source's state to itself", async () => {
    const one = provider({ A: quote("A") });
    const two = provider({ A: quote("A") });
    await defineQuoteSource({ id: "one", provider: one.p }).fetch(fakeContext(), {
      symbols: ["A"],
    });
    await defineQuoteSource({ id: "two", provider: two.p }).fetch(fakeContext(), {
      symbols: ["A"],
    });
    expect([one.asked, two.asked]).toEqual([["A"], ["A"]]);
  });
});
