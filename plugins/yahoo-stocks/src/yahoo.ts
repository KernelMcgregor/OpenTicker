// Yahoo Finance's v8 chart endpoint, the one Yahoo endpoint this plugin reads. Unofficial; the v7
// quote endpoint needs a cookie and crumb and is never used (docs/data-sources.md). Every field is
// read in normalize.ts; nothing here reads one.
import { type Http, HttpError, isHttpError } from "@openticker/plugin-sdk";
import { isSymbol, type QuoteProvider } from "@openticker/plugin-sdk/stocks";
import { isNotFound, normalize } from "./normalize";

const API = "https://query1.finance.yahoo.com/v8/finance/chart";

/**
 * The chart's URL for `symbol`: one day of daily bars, so `meta.chartPreviousClose` is the last
 * session's close.
 */
export function chartUrl(symbol: string): string {
  if (!isSymbol(symbol)) throw new Error(`not a symbol: ${JSON.stringify(symbol)}`);
  return `${API}/${encodeURIComponent(symbol)}?range=1d&interval=1d`;
}

/** One symbol's chart, as raw JSON. */
export function chart(http: Http, symbol: string): Promise<unknown> {
  return http.getJson(chartUrl(symbol));
}

/** The Yahoo provider: one chart request per symbol, read from its `meta`. */
export const yahoo: QuoteProvider = {
  async quote(http, symbol, now) {
    let raw: unknown;
    try {
      raw = await chart(http, symbol);
    } catch (err) {
      // Yahoo answers an unknown symbol with a 404.
      if (isHttpError(err) && err.kind === "status" && err.status === 404) return null;
      throw err;
    }
    const quote = normalize(raw, { symbol, now });
    // The core rejects a 404 before its body gets here, so this is a 200 that carries the same
    // "Not Found" error.
    if (quote !== null || isNotFound(raw)) return quote;
    throw new HttpError("invalid-response", `${symbol}: no chart meta`);
  },
};
