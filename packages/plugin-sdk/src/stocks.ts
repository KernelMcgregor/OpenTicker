// The stocks module's provider interface (docs/data-sources.md): a provider reads one symbol into
// a `Quote`, and `defineQuoteSource()` makes any provider a source. Plugins never import each other
// (ADR 0004), so Yahoo (the default) and the keyed providers (Finnhub…) share the watchlist, the
// item and the pacing through here, and differ only in how one symbol is read.
// `import { defineQuoteSource } from "@openticker/plugin-sdk/stocks"`.

import {
  defineSource,
  type Http,
  HttpError,
  isHttpError,
  type SourceDefinition,
  type TickerItem,
} from "./index";

/** `pre` (pre-market), `open`, `after` (after-hours) or `closed`. A coin is always `open`. */
export type MarketState = "pre" | "open" | "after" | "closed";

/** One symbol's quote, as a provider reads it. Untrusted text: plain text only. */
export interface Quote {
  /** As it was asked for: `AAPL`, `^GSPC`, `BTC-USD`. */
  readonly symbol: string;
  readonly price: number;
  /** The last session's close (for a coin, the provider's day start); change is measured from it. */
  readonly previousClose: number;
  readonly marketState: MarketState;
  /** The company, fund, index or coin name: `Apple Inc.`, `Bitcoin`. */
  readonly name?: string;
  /** In the quote's currency, if the provider has it. */
  readonly marketCap?: number;
  /** The symbol's page at the provider, http(s) only. */
  readonly url?: string;
  /** The decimal places the provider quotes the price in; the change is rounded to them. */
  readonly decimals?: number;
  /** A logo URL on one of the plugin's declared hosts, http(s) only (`docs/logos.md`). */
  readonly logo?: string;
}

/** A stocks provider: Yahoo, Finnhub… */
export interface QuoteProvider {
  /**
   * Reads one symbol. Resolves `null` for a symbol the provider has no quote for; rejects with an
   * `HttpError` when it can't be read now (the source keeps its last quote).
   */
  quote(http: Http, symbol: string, now: number): Promise<Quote | null>;
}

/** A stocks module's config: the watchlist, in the order it plays. */
export interface StocksConfig {
  readonly symbols: readonly string[];
}

/**
 * The most symbols read. The first refresh reads them all, and at 1 request a second per host the
 * last starts about 20 s in, inside the core's 30 s fetch timeout.
 */
export const MAX_SYMBOLS = 20;
/** The source's safe minimum between refreshes (docs/data-sources.md, 15 s for stocks). */
export const MIN_GAP_MS = 15_000;
/**
 * How long a full pass over the watchlist takes. One pace until US market hours (#51) set it by
 * market state: 15–30 s open, 2 min pre-market and after-hours, 30 min closed.
 */
export const INTERVAL_MS = 2 * 60_000;

/** Upper-case letters and digits, with `^` (indexes), `.` `-` (share classes, coins) and `=`. */
const SYMBOL = /^[A-Z0-9^][A-Z0-9^.=-]{0,19}$/;

/** Whether `symbol` is a symbol that's safe to put in a URL path. */
export function isSymbol(symbol: unknown): symbol is string {
  return typeof symbol === "string" && SYMBOL.test(symbol);
}

/** The watchlist from `config`: upper-cased, valid, each once, at most {@link MAX_SYMBOLS}. */
export function watchlist(config: unknown): string[] {
  const symbols = (config as Partial<StocksConfig> | undefined)?.symbols;
  if (!Array.isArray(symbols)) return [];
  const list: string[] = [];
  for (const raw of symbols) {
    const symbol = typeof raw === "string" ? raw.trim().toUpperCase() : raw;
    if (isSymbol(symbol) && !list.includes(symbol)) list.push(symbol);
  }
  return list.slice(0, MAX_SYMBOLS);
}

/**
 * How to read `n` symbols once per `intervalMs`: `perCall` of them a refresh, a refresh every
 * `everyMs`, never closer than {@link MIN_GAP_MS}. The core spaces the requests inside a refresh
 * (1 a second per host), so the requests spread across the whole interval.
 */
export function spread(n: number, intervalMs: number): { perCall: number; everyMs: number } {
  const most = Math.max(1, Math.min(n, Math.floor(intervalMs / MIN_GAP_MS)));
  const perCall = Math.ceil(n / most);
  // As few refreshes as that batch size needs, so no symbol is read twice in a pass.
  const calls = Math.ceil(n / perCall);
  return { perCall, everyMs: Math.max(MIN_GAP_MS, Math.floor(intervalMs / calls)) };
}

/** `value` to `decimals` places, without float noise or a negative zero. */
const round = (value: number, decimals: number) => Number(value.toFixed(decimals)) + 0;

/** The item for `quote`, `rank`th in the watchlist. */
export function quoteItem(
  quote: Quote,
  { source, rank, now }: { source: string; rank: number; now: number },
): TickerItem {
  const decimals = Math.min(8, Math.max(0, Math.trunc(quote.decimals ?? 2)));
  const change = quote.price - quote.previousClose;
  return {
    id: `quote:${quote.symbol}`,
    source,
    updatedAt: now,
    ...(quote.url === undefined ? {} : { url: quote.url }),
    kind: "quote",
    symbol: quote.symbol,
    price: quote.price,
    change: round(change, decimals),
    changePct: quote.previousClose > 0 ? round((change / quote.previousClose) * 100, 2) : 0,
    marketState: quote.marketState,
    ...(quote.name === undefined ? {} : { name: quote.name }),
    ...(quote.marketCap === undefined ? {} : { marketCap: quote.marketCap }),
    ...(quote.logo === undefined ? {} : { logo: quote.logo }),
    rank,
  };
}

/** What a source remembers of a symbol: its last quote and when it was read, or `null` if unknown. */
type Known = { readonly quote: Quote; readonly at: number } | null;

/**
 * A stocks source from `provider`: one request per symbol, spread across the interval. The first
 * refresh (and a symbol just added) reads at once, so the whole watchlist shows; after that each
 * refresh reads the next few symbols in turn and returns every symbol's latest quote, in watchlist
 * order. A symbol that fails, or stops being found, keeps its last quote; a 429, or a refresh
 * where every read fails, fails the refresh so the core backs off.
 */
export function defineQuoteSource({
  id,
  provider,
}: {
  id: string;
  provider: QuoteProvider;
}): SourceDefinition<StocksConfig> {
  // Each source's own memory, in the worker, across refreshes: every symbol asked for, and what
  // came back for those that answered.
  const asked = new Set<string>();
  const known = new Map<string, Known>();
  let next = 0;
  return defineSource<StocksConfig>({
    id,
    async fetch(ctx, config) {
      const symbols = watchlist(config);
      for (const symbol of asked) {
        if (!symbols.includes(symbol)) {
          asked.delete(symbol);
          known.delete(symbol);
        }
      }
      if (symbols.length === 0) return { items: [] };
      next %= symbols.length;
      const { perCall, everyMs } = spread(symbols.length, INTERVAL_MS);
      let batch = symbols.filter((symbol) => !asked.has(symbol));
      if (batch.length === 0) {
        // `perCall` is at most the watchlist's length, so no symbol comes up twice.
        batch = Array.from(
          { length: perCall },
          (_, i) => symbols[(next + i) % symbols.length] as string,
        );
        next = (next + perCall) % symbols.length;
      }
      for (const symbol of batch) asked.add(symbol);

      const now = ctx.now();
      const read = await Promise.allSettled(
        batch.map((symbol) => provider.quote(ctx.http, symbol, now)),
      );
      read.forEach((outcome, i) => {
        const symbol = batch[i] as string;
        if (outcome.status === "rejected") {
          const reason = outcome.reason;
          ctx.log.warn(`${symbol}: ${isHttpError(reason) ? reason.kind : "failed"}`);
        } else if (outcome.value === null) {
          // A symbol that has had a quote keeps it: one "not found" may be the provider's blip.
          ctx.log.warn(`${symbol}: no quote`);
          if (!known.get(symbol)) known.set(symbol, null);
        } else {
          known.set(symbol, { quote: { ...outcome.value, symbol }, at: now });
        }
      });
      // Every symbol is on the provider's host, so a 429 on one is a 429 for all.
      for (const outcome of read) {
        if (outcome.status === "rejected" && isHttpError(outcome.reason)) {
          if (outcome.reason.kind === "rate-limited") throw outcome.reason;
        }
      }
      if (read.every((outcome) => outcome.status === "rejected")) {
        const first = read[0] as PromiseRejectedResult;
        throw first.reason ?? new HttpError("network", "no quote could be read");
      }

      const items = symbols.flatMap((symbol, i) => {
        const last = known.get(symbol);
        return last ? [quoteItem(last.quote, { source: id, rank: i + 1, now: last.at })] : [];
      });
      return { items, nextRefreshMs: everyMs };
    },
  });
}
