// Hand-built quotes for the card tests, goldens and playground: the mockup's watchlist and coins
// (`STOCKS` and `CRYPTO` in docs/design-refs/board-mockup.html), plus edge cases. No source's data.
import type { TickerItem } from "../types";

export type QuoteItem = Extract<TickerItem, { kind: "quote" }>;

const sample = { source: "sample", updatedAt: 0 } as const;

function quote(
  symbol: string,
  price: number,
  changePct: number,
  more: Partial<QuoteItem> = {},
): QuoteItem {
  return {
    ...sample,
    id: `quote:${symbol}`,
    kind: "quote",
    symbol,
    price,
    change: Math.round(price * changePct) / 100,
    changePct,
    marketState: "open",
    ...more,
  };
}

const T = 1e12;

/** The mockup's watchlist, ranked, with market caps. */
export const SAMPLE_STOCKS: readonly QuoteItem[] = [
  quote("AAPL", 232.63, 1.73, { rank: 1, marketCap: 3.61 * T }),
  quote("NVDA", 139.91, 3.08, { rank: 2, marketCap: 3.42 * T }),
  quote("MSFT", 426.19, -0.42, { rank: 3, marketCap: 3.17 * T }),
  quote("AMZN", 227.03, 0.91, { rank: 4, marketCap: 2.38 * T }),
  quote("GOOGL", 172.4, -1.12, { rank: 5, marketCap: 2.1 * T }),
  quote("TSLA", 345.81, 4.65, { rank: 6, marketCap: 1.11 * T }),
];

/** The mockup's coins: no rank, a name, `24H`. */
export const SAMPLE_COINS: readonly QuoteItem[] = [
  quote("BTC", 97_412, 2.41, { name: "Bitcoin", crypto: true }),
  quote("ETH", 3_618.2, 1.07, { name: "Ethereum", crypto: true }),
  quote("SOL", 231.55, -3.8, { name: "Solana", crypto: true }),
  quote("XRP", 2.31, 6.12, { name: "XRP", crypto: true }),
  quote("DOGE", 0.4127, -2.95, { name: "Dogecoin", crypto: true }),
];

export const AAPL = SAMPLE_STOCKS[0] as QuoteItem;
export const MSFT_DOWN = SAMPLE_STOCKS[2] as QuoteItem;
export const BTC = SAMPLE_COINS[0] as QuoteItem;

/** Only the required fields: no rank box, no market cap, a lettermark tile. */
export const BARE_STOCK = quote("SPY", 604.12, 0.38);

/** Unchanged on the day: no arrow, the change muted. */
export const FLAT_STOCK = quote("KO", 62.5, 0, { rank: 7, marketCap: 0.27 * T });

/** A two-digit rank, a long symbol and a five-digit price. */
export const WIDE_STOCK = quote("BRK.A", 712_345.67, -0.06, { rank: 12, marketCap: 1.03 * T });

/** Edge cases in one row. */
export const EDGE_QUOTES: readonly QuoteItem[] = [BARE_STOCK, FLAT_STOCK, WIDE_STOCK];
