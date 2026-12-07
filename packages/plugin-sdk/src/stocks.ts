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
import { nextSessionChange, usMarketSession } from "./market-hours";

export { nextSessionChange, usMarketSession } from "./market-hours";

/** `pre` (pre-market), `open`, `after` (after-hours) or `closed`. A coin is always `open`. */
export type MarketState = "pre" | "open" | "after" | "closed";

/** One symbol's quote, as a provider reads it. Untrusted text: plain text only. */
export interface Quote {
  /**
   * The symbol the board shows (ADR 0033): `AAPL`, `^GSPC`, and a coin's base, `BTC`. The source
   * still keys the quote by the symbol it asked for (`BTC-USD`).
   */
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
  /** Set for a coin: it plays on the CRYPTO channel, as the Crypto card (ADR 0033). */
  readonly crypto?: boolean;
}

/** A stocks provider: Yahoo, Finnhub… */
export interface QuoteProvider {
  /**
   * Reads one symbol. Resolves `null` for a symbol the provider has no quote for; rejects with an
   * `HttpError` when it can't be read now (the source keeps its last quote).
   */
  quote(http: Http, symbol: string, now: number): Promise<Quote | null>;
}

/**
 * A stocks module's config: the stocks, ETFs and indexes, and the coins, each in the order it
 * plays (docs/spec.md, Stocks and crypto).
 */
export interface StocksConfig {
  readonly symbols: readonly string[];
  readonly coins?: readonly string[];
}

/**
 * The channel a quote plays on, as its item's `group` (ADR 0032): `plugin.json` labels them. It
 * follows the quote's asset class, not the list it's in, so a coin in `symbols` is still a coin.
 */
export const STOCKS_GROUP = "STOCKS";
export const CRYPTO_GROUP = "CRYPTO";

/**
 * The most symbols read. The first refresh reads them all, and at 1 request a second per host the
 * last starts about 20 s in, inside the core's 30 s fetch timeout.
 */
export const MAX_SYMBOLS = 20;
/** The source's safe minimum between refreshes (docs/data-sources.md, 15 s for stocks). */
export const MIN_GAP_MS = 15_000;
/**
 * How long a full pass over the watchlist takes in each market state (docs/data-sources.md): 30 s
 * open (a refresh every 15 s), 2 min pre-market and after-hours, 30 min closed.
 */
export const PASS_MS: Readonly<Record<MarketState, number>> = {
  open: 30_000,
  pre: 2 * 60_000,
  after: 2 * 60_000,
  closed: 30 * 60_000,
};

/** Upper-case letters and digits, with `^` (indexes), `.` `-` (share classes, coins) and `=`. */
const SYMBOL = /^[A-Z0-9^][A-Z0-9^.=-]{0,19}$/;

/** Whether `symbol` is a symbol that's safe to put in a URL path. */
export function isSymbol(symbol: unknown): symbol is string {
  return typeof symbol === "string" && SYMBOL.test(symbol);
}

/**
 * The watchlist from `config`, `symbols` then `coins`: upper-cased, valid, each once, at most
 * {@link MAX_SYMBOLS} in all.
 */
export function watchlist(config: unknown): string[] {
  const { symbols, coins } = (config ?? {}) as Partial<Record<keyof StocksConfig, unknown>>;
  const list: string[] = [];
  for (const raw of [symbols, coins].flatMap((l) => (Array.isArray(l) ? l : []))) {
    const symbol = typeof raw === "string" ? raw.trim().toUpperCase() : raw;
    if (isSymbol(symbol) && !list.includes(symbol)) list.push(symbol);
  }
  return list.slice(0, MAX_SYMBOLS);
}

/** How many entries `config`'s two lists hold, before {@link watchlist} cleans and cuts them. */
const listedCount = (config: unknown): number => {
  const { symbols, coins } = (config ?? {}) as Partial<Record<keyof StocksConfig, unknown>>;
  return [symbols, coins].reduce<number>((n, l) => n + (Array.isArray(l) ? l.length : 0), 0);
};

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

/**
 * The item for `quote`, `rank`th on its channel, with the id of `key`, the symbol asked for (the
 * quote's own by default).
 */
export function quoteItem(
  quote: Quote,
  {
    source,
    rank,
    now,
    key = quote.symbol,
  }: { source: string; rank: number; now: number; key?: string },
): TickerItem {
  const decimals = Math.min(8, Math.max(0, Math.trunc(quote.decimals ?? 2)));
  const change = quote.price - quote.previousClose;
  const crypto = quote.crypto === true;
  return {
    id: `quote:${key}`,
    source,
    updatedAt: now,
    group: crypto ? CRYPTO_GROUP : STOCKS_GROUP,
    ...(quote.url === undefined ? {} : { url: quote.url }),
    kind: "quote",
    // The provider's display symbol, if it's a plain one; else the symbol asked for.
    symbol: isSymbol(quote.symbol) ? quote.symbol : key,
    price: quote.price,
    change: round(change, decimals),
    changePct: quote.previousClose > 0 ? round((change / quote.previousClose) * 100, 2) : 0,
    marketState: quote.marketState,
    ...(quote.name === undefined ? {} : { name: quote.name }),
    ...(quote.marketCap === undefined ? {} : { marketCap: quote.marketCap }),
    ...(quote.logo === undefined ? {} : { logo: quote.logo }),
    rank,
    ...(crypto ? { crypto } : {}),
  };
}

/**
 * How long a quote's own market state sets its pace. After that (a stock last seen open that keeps
 * failing) the US calendar alone does, so it can't be read at the open pace all night.
 */
const STATE_TRUSTED_MS = 10 * 60_000;

/** What a source remembers of a symbol: its last quote and when it was read, or `null` if unknown. */
type Known = { readonly quote: Quote; readonly at: number } | null;

/** A rotation through the symbols at one pace: where it's up to, and when its next batch is due. */
interface Rotation {
  next: number;
  due: number;
}

/**
 * A stocks source from `provider`: one request per symbol, spread across a pass ({@link PASS_MS}).
 * The first refresh (and a symbol just added) reads at once, so the whole watchlist shows; after
 * that each refresh reads the next few symbols in turn and returns every symbol's latest quote:
 * the stocks, then the coins, each in watchlist order and ranked on its own channel. A symbol's
 * pass is the faster of the US market's session now and the state its last quote had (for 10 min
 * after it was read): a coin is always `open`, so it stays live while the stocks beside it slow
 * down, and a stock last read before the close is read again soon. Symbols at each pace rotate on
 * their own, and every wait ends when the US session next changes. A symbol that fails, or stops
 * being found, keeps its last quote; a 429, or a refresh where every read fails, fails the
 * refresh so the core backs off. A watchlist cut at {@link MAX_SYMBOLS} is warned about once.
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
  /** The watchlist length last warned about as cut, so the warning comes once per change. */
  let cutWarned = 0;
  const known = new Map<string, Known>();
  const paces = new Map<number, Rotation>();
  /** The symbols at each pace at `now`, in watchlist order, with their rotation. */
  const rotations = (symbols: readonly string[], now: number) => {
    const session = PASS_MS[usMarketSession(now)];
    const ends = nextSessionChange(now);
    const byPass = new Map<number, string[]>();
    for (const symbol of symbols) {
      const last = known.get(symbol);
      const state = last && now - last.at <= STATE_TRUSTED_MS ? last.quote.marketState : "closed";
      const passMs = Math.min(session, PASS_MS[state]);
      byPass.set(passMs, [...(byPass.get(passMs) ?? []), symbol]);
    }
    return [...byPass].map(([passMs, list]) => {
      const at = paces.get(passMs) ?? { next: 0, due: 0 };
      paces.set(passMs, at);
      return { at, symbols: list, passMs, ends };
    });
  };
  return defineSource<StocksConfig>({
    id,
    async fetch(ctx, config) {
      const symbols = watchlist(config);
      const listed = listedCount(config);
      if (listed > MAX_SYMBOLS && listed !== cutWarned) {
        ctx.log.warn(
          `watchlist has ${listed} symbols and coins; only the first ${MAX_SYMBOLS} play`,
        );
      }
      cutWarned = listed > MAX_SYMBOLS ? listed : 0;
      for (const symbol of asked) {
        if (!symbols.includes(symbol)) {
          asked.delete(symbol);
          known.delete(symbol);
        }
      }
      if (symbols.length === 0) return { items: [] };
      const now = ctx.now();
      const batch = symbols.filter((symbol) => !asked.has(symbol));
      if (batch.length === 0) {
        // Every rotation that's due, or the one due soonest if the core asks early.
        const all = rotations(symbols, now);
        let due = all.filter((rotation) => rotation.at.due <= now);
        if (due.length === 0) due = [...all].sort((a, b) => a.at.due - b.at.due).slice(0, 1);
        for (const { at, symbols: list, passMs } of due) {
          // `perCall` is at most the list's length, so no symbol comes up twice.
          const { perCall } = spread(list.length, passMs);
          at.next %= list.length;
          for (let i = 0; i < perCall; i++) batch.push(list[(at.next + i) % list.length] as string);
          at.next = (at.next + perCall) % list.length;
        }
      }
      for (const symbol of batch) asked.add(symbol);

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
          known.set(symbol, { quote: outcome.value, at: now });
        }
      });
      // A rotation read from now is next due a pass's share later, or when the session changes.
      const all = rotations(symbols, now);
      for (const { at, symbols: list, passMs, ends } of all) {
        if (!list.some((symbol) => batch.includes(symbol))) continue;
        at.due = Math.min(now + spread(list.length, passMs).everyMs, ends);
      }
      const wait = Math.min(...all.map(({ at }) => at.due)) - now;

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

      // Each channel's quotes together (ADR 0032), stocks first, ranked in watchlist order.
      const quotes = symbols.flatMap((key) => {
        const last = known.get(key);
        return last ? [{ key, ...last }] : [];
      });
      const items = [false, true].flatMap((coins) =>
        quotes
          .filter(({ quote }) => (quote.crypto === true) === coins)
          .map(({ key, quote, at }, i) =>
            quoteItem(quote, { source: id, rank: i + 1, now: at, key }),
          ),
      );
      return { items, nextRefreshMs: Math.max(MIN_GAP_MS, wait) };
    },
  });
}
