import { describe, expect, it } from "vitest";
import { HttpError, type TickerItem } from "./index";
import {
  defineQuoteSource,
  isSymbol,
  MAX_SYMBOLS,
  MIN_GAP_MS,
  PASS_MS,
  type Quote,
  type QuoteProvider,
  quoteItem,
  spread,
  watchlist,
} from "./stocks";
import { fakeContext } from "./testing";

/** Sunday 6 December 2026, 18:00 in New York: the market's closed. */
const NOW = Date.UTC(2026, 11, 6, 23, 0);
const INTERVAL_MS = PASS_MS.closed;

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

  it("adds the coins after the symbols, each once, with at most 20 in all", () => {
    expect(watchlist({ symbols: ["AAPL"], coins: ["btc-usd", "AAPL", "x/y", "ETH-USD"] })).toEqual([
      "AAPL",
      "BTC-USD",
      "ETH-USD",
    ]);
    expect(watchlist({ symbols: [], coins: ["BTC-USD"] })).toEqual(["BTC-USD"]);
    expect(watchlist({ coins: "BTC-USD", symbols: ["AAPL"] })).toEqual(["AAPL"]);
    const many = Array.from({ length: 15 }, (_, i) => `S${i}`);
    const coins = Array.from({ length: 10 }, (_, i) => `C${i}-USD`);
    expect(watchlist({ symbols: many, coins })).toEqual([...many, ...coins.slice(0, 5)]);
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
    // Open, a pass is 30 s: two refreshes 15 s apart, each reading half the watchlist.
    expect(spread(20, PASS_MS.open)).toEqual({ perCall: 10, everyMs: 15_000 });
    expect(spread(1, PASS_MS.open)).toEqual({ perCall: 1, everyMs: 30_000 });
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
      group: "STOCKS",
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

  it("puts a coin on the CRYPTO channel, marked, with the id of the symbol asked for", () => {
    const item = quoteItem(
      { ...quote("BTC", 97_412, 95_000), marketState: "open", crypto: true },
      { source: "s", rank: 1, now: NOW, key: "BTC-USD" },
    );
    expect(item).toMatchObject({
      id: "quote:BTC-USD",
      symbol: "BTC",
      group: "CRYPTO",
      crypto: true,
    });
    const stock = quoteItem(
      { ...quote("AAPL"), crypto: false },
      { source: "s", rank: 1, now: NOW },
    );
    expect(stock).toMatchObject({ id: "quote:AAPL", group: "STOCKS" });
    expect(stock).not.toHaveProperty("crypto");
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

  it("returns the stocks then the coins, each ranked on its own channel, keyed as asked (#268)", async () => {
    const coin = (symbol: string): Quote => ({
      ...quote(symbol),
      marketState: "open",
      crypto: true,
    });
    const { p, asked } = provider({
      AAPL: quote("AAPL"),
      "BTC-USD": coin("BTC"),
      NVDA: quote("NVDA"),
      "ETH-USD": coin("ETH"),
    });
    const source = defineQuoteSource({ id: "s", provider: p });
    const { items } = await source.fetch(fakeContext({ now: NOW }), {
      // A coin among the stocks still plays on CRYPTO: by asset class, not by list.
      symbols: ["AAPL", "BTC-USD", "NVDA"],
      coins: ["ETH-USD"],
    });
    expect(asked).toEqual(["AAPL", "BTC-USD", "NVDA", "ETH-USD"]);
    const quotes = items.flatMap((item) => (item.kind === "quote" ? [item] : []));
    expect(quotes.map((q) => [q.group, q.id, q.symbol, q.rank])).toEqual([
      ["STOCKS", "quote:AAPL", "AAPL", 1],
      ["STOCKS", "quote:NVDA", "NVDA", 2],
      ["CRYPTO", "quote:BTC-USD", "BTC", 1],
      ["CRYPTO", "quote:ETH-USD", "ETH", 2],
    ]);
  });

  it("warns once when the watchlist is cut at 20, and shows a bad display symbol as asked", async () => {
    const odd: Quote = { ...quote("<b>BTC</b>"), crypto: true };
    const { p } = provider({ "BTC-USD": odd });
    const source = defineQuoteSource({ id: "s", provider: p });
    const config = { symbols: [], coins: ["BTC-USD"] };
    const { items } = await source.fetch(fakeContext({ now: NOW }), config);
    expect(items).toMatchObject([{ id: "quote:BTC-USD", symbol: "BTC-USD" }]);

    const stocks = Array.from({ length: 18 }, (_, i) => `S${i}`);
    const answers = Object.fromEntries(stocks.map((s) => [s, quote(s)]));
    const cut = defineQuoteSource({ id: "s", provider: provider(answers).p });
    const big = { symbols: stocks, coins: ["A-USD", "B-USD", "C-USD"] };
    const first = fakeContext({ now: NOW });
    await cut.fetch(first, big).catch(() => undefined);
    expect(first.warnings).toContain("watchlist has 21 symbols and coins; only the first 20 play");
    const again = fakeContext({ now: NOW + MIN_GAP_MS });
    await cut.fetch(again, big).catch(() => undefined);
    expect(again.warnings.filter((w) => w.startsWith("watchlist"))).toEqual([]);
  });

  it("has no CRYPTO items without coins, and no STOCKS items without stocks", async () => {
    const coin: Quote = { ...quote("BTC"), marketState: "open", crypto: true };
    const { p } = provider({ AAPL: quote("AAPL"), "BTC-USD": coin });
    const stocks = await defineQuoteSource({ id: "s", provider: p }).fetch(
      fakeContext({ now: NOW }),
      { symbols: ["AAPL"], coins: [] },
    );
    expect(stocks.items.map((i) => i.group)).toEqual(["STOCKS"]);
    const coins = await defineQuoteSource({ id: "s", provider: p }).fetch(
      fakeContext({ now: NOW }),
      { symbols: [], coins: ["BTC-USD"] },
    );
    expect(coins.items.map((i) => i.group)).toEqual(["CRYPTO"]);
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

describe("pacing by US market hours (#51)", () => {
  /** A time written with its New York offset. */
  const at = (iso: string) => Date.parse(iso);
  /** A coin: its provider says it's trading at any hour. */
  const coin = (symbol: string): Quote => ({ ...quote(symbol), marketState: "open" });

  /** The wait after a first refresh of `symbols` at `now`. */
  async function firstWait(symbols: string[], now: number, answers: Record<string, Quote> = {}) {
    const { p } = provider(Object.fromEntries(symbols.map((s) => [s, answers[s] ?? quote(s)])));
    const source = defineQuoteSource({ id: "s", provider: p });
    return (await source.fetch(fakeContext({ now }), { symbols })).nextRefreshMs;
  }

  /** Runs a source from `from` to `to`, each refresh when the last one asked; the reads and waits. */
  async function run(symbols: string[], answers: Record<string, Quote>, from: number, to: number) {
    const reads: { symbol: string; at: number }[] = [];
    const p: QuoteProvider = {
      async quote(_http, symbol, now) {
        reads.push({ symbol, at: now });
        return answers[symbol] ?? quote(symbol);
      },
    };
    const source = defineQuoteSource({ id: "s", provider: p });
    const waits: number[] = [];
    for (let t = from; t < to; ) {
      const { nextRefreshMs } = await source.fetch(fakeContext({ now: t }), { symbols });
      waits.push(nextRefreshMs as number);
      t += nextRefreshMs as number;
    }
    return { reads, waits };
  }

  it("passes over the watchlist in 30 s open, 2 min pre-market and after-hours, 30 min closed", () => {
    expect(PASS_MS).toEqual({ open: 30_000, pre: 120_000, after: 120_000, closed: 30 * 60_000 });
  });

  it("paces a stock by the session it's read in", async () => {
    const waits: [string, number][] = [
      ["2026-12-08T10:00:00-05:00", 30_000], // open: one symbol, read every 30 s
      ["2026-12-08T08:00:00-05:00", 120_000], // pre-market
      ["2026-12-08T17:00:00-05:00", 120_000], // after-hours
      ["2026-12-08T22:00:00-05:00", 30 * 60_000], // closed for the night
      ["2026-12-12T12:00:00-05:00", 30 * 60_000], // Saturday
      ["2026-12-25T10:00:00-05:00", 30 * 60_000], // Christmas
    ];
    for (const [time, wait] of waits) expect(await firstWait(["AAPL"], at(time)), time).toBe(wait);
    // Two symbols open: a refresh every 15 s, one symbol each.
    expect(await firstWait(["AAPL", "NVDA"], at("2026-12-08T10:00:00-05:00"))).toBe(15_000);
  });

  it("cuts a slow wait short when the next session starts, but never below 15 s", async () => {
    expect(await firstWait(["AAPL"], at("2026-12-08T03:50:00-05:00"))).toBe(10 * 60_000);
    expect(await firstWait(["AAPL"], at("2026-12-08T09:29:00-05:00"))).toBe(60_000);
    expect(await firstWait(["AAPL"], at("2026-12-08T09:29:50-05:00"))).toBe(MIN_GAP_MS);
    expect(await firstWait(["AAPL"], at("2026-11-27T12:58:00-05:00"))).toBe(30_000);
  });

  it("reads a coin at the open pace while the stocks beside it are closed", async () => {
    const answers = { "BTC-USD": coin("BTC-USD") };
    expect(await firstWait(["AAPL", "BTC-USD"], NOW, answers)).toBe(30_000);
    const { reads, waits } = await run(["AAPL", "BTC-USD"], answers, NOW, NOW + 60 * 60_000);
    const times = (symbol: string) => reads.filter((r) => r.symbol === symbol).map((r) => r.at);
    // Every 30 s for an hour; AAPL once at first, then once every 30 min.
    expect(times("BTC-USD")).toHaveLength(120);
    expect(times("AAPL")).toEqual([NOW, NOW + 30 * 60_000]);
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(MIN_GAP_MS);
  });

  it("reads every symbol at least every 30 s while the market's open", async () => {
    const symbols = Array.from({ length: 20 }, (_, i) => `S${i}`);
    const open = at("2026-12-08T09:30:00-05:00");
    const { reads, waits } = await run(symbols, {}, open, open + 60 * 60_000);
    for (const symbol of symbols) {
      const times = reads.filter((r) => r.symbol === symbol).map((r) => r.at);
      const gaps = times.slice(1).map((t, i) => t - (times[i] as number));
      expect(Math.max(...gaps), symbol).toBeLessThanOrEqual(30_000);
    }
    expect(new Set(waits)).toEqual(new Set([15_000]));
  });

  it("never asks again sooner than 15 s, or later than 30 min, through Thanksgiving week", async () => {
    // A full day, the holiday, the early close and the weekend.
    const symbols = ["SPY", "AAPL", "NVDA", "^GSPC", "MSFT"];
    const from = at("2026-11-25T00:00:00-05:00");
    const { reads, waits } = await run(symbols, {}, from, at("2026-11-30T00:00:00-05:00"));
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(MIN_GAP_MS);
    expect(Math.max(...waits)).toBeLessThanOrEqual(30 * 60_000);
    // Thanksgiving: a pass every 30 min, all day.
    const thursday = reads.filter(
      (r) => r.at >= at("2026-11-26T00:00:00-05:00") && r.at < at("2026-11-27T00:00:00-05:00"),
    );
    expect(thursday).toHaveLength(48 * symbols.length);
  });

  it("reads a stock last seen open again soon after the close, then slows down", async () => {
    // Read at 15:59:50 while open; the close at 16:00 is after-hours by the calendar.
    const answers: Record<string, Quote | null | HttpError> = {
      AAPL: { ...quote("AAPL"), marketState: "open" },
    };
    const { p } = provider(answers);
    const source = defineQuoteSource({ id: "s", provider: p });
    const config = { symbols: ["AAPL"] };
    const read = async (time: string) =>
      (await source.fetch(fakeContext({ now: at(time) }), config)).nextRefreshMs;
    expect(await read("2026-12-08T15:59:50-05:00")).toBe(MIN_GAP_MS);
    answers.AAPL = { ...quote("AAPL"), marketState: "after" };
    expect(await read("2026-12-08T16:00:05-05:00")).toBe(PASS_MS.after);
    answers.AAPL = quote("AAPL");
    expect(await read("2026-12-08T20:00:30-05:00")).toBe(PASS_MS.closed);
  });

  it("slows a stock last seen open that then keeps failing, once that quote is 10 min old", async () => {
    const answers: Record<string, Quote | null | HttpError> = {
      AAPL: { ...quote("AAPL"), marketState: "open" },
      MSFT: quote("MSFT"),
    };
    const { p, asked } = provider(answers);
    const source = defineQuoteSource({ id: "s", provider: p });
    const config = { symbols: ["AAPL", "MSFT"] };
    let t = at("2026-12-08T15:59:00-05:00");
    await source.fetch(fakeContext({ now: t }), config);
    answers.AAPL = new HttpError("status", "HTTP 503", 503);
    asked.length = 0;
    // Through the night: read until the waits settle, then count an hour's reads of AAPL.
    const night = at("2026-12-08T21:00:00-05:00");
    // A failed refresh waits at least twice the last interval: the core's backoff.
    let wait = MIN_GAP_MS;
    while (t < night + 60 * 60_000) {
      if (t >= night) asked.push(`@${t}`);
      const result = await source.fetch(fakeContext({ now: t }), config).catch(() => null);
      wait = result ? (result.nextRefreshMs as number) : 2 * wait;
      t += wait;
    }
    const hour = asked.slice(asked.findIndex((a) => a.startsWith("@")));
    expect(hour.filter((a) => a === "AAPL").length).toBeLessThanOrEqual(2);
  });

  it("starts the pre-market pace at 4:00, not up to 30 min after", async () => {
    const from = at("2026-12-08T03:00:00-05:00");
    const { reads } = await run(["AAPL"], {}, from, at("2026-12-08T04:05:00-05:00"));
    expect(reads.map((r) => r.at)).toContain(at("2026-12-08T04:00:00-05:00"));
  });
});
