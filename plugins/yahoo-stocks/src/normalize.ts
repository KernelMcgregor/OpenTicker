// Pure: one Yahoo v8 chart response in, one quote out, from `chart.result[0].meta`. The endpoint is
// unofficial, so every field it sends is read here and nowhere else (README.md), and anything
// missing or odd drops that field, or the quote, rather than throwing.
import type { MarketState, Quote } from "@openticker/plugin-sdk/stocks";

export interface Options {
  /**
   * The symbol asked for; the quote shows it (a coin, its base coin), whatever the response calls
   * itself.
   */
  readonly symbol: string;
  readonly now: number;
}

/** The longest name kept: the card draws far less. */
export const MAX_NAME = 40;
/** The most decimal places a price hint may ask for. */
const MAX_DECIMALS = 8;

// ---------- reading untrusted JSON ----------

type Json = Readonly<Record<string, unknown>>;

const obj = (value: unknown): Json =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
const first = (value: unknown): unknown => (Array.isArray(value) ? value[0] : undefined);
/** A finite number; Yahoo sends numbers as numbers. */
const num = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;
/** One line of plain text: control and format characters gone, spaces collapsed, capped. */
const text = (value: unknown, max: number): string | undefined => {
  if (typeof value !== "string") return undefined;
  const line = value
    .replace(/\p{Cc}/gu, " ")
    .replace(/\p{Cf}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return line === "" ? undefined : Array.from(line).slice(0, max).join("");
};

const meta = (raw: unknown): Json => obj(obj(first(obj(obj(raw).chart).result)).meta);

/** Whether `raw` is Yahoo saying it has no such symbol (`chart.error`, no result). */
export function isNotFound(raw: unknown): boolean {
  const chart = obj(obj(raw).chart);
  return chart.result === null && Object.keys(obj(chart.error)).length > 0;
}

// ---------- the quote ----------

/** Seconds since the epoch, as Yahoo's trading periods give them, for one period. */
const within = (period: unknown, seconds: number): boolean => {
  const start = num(obj(period).start);
  const end = num(obj(period).end);
  return start !== undefined && end !== undefined && start <= seconds && seconds < end;
};

/**
 * Where `now` falls in the session Yahoo sends (`currentTradingPeriod`): pre-market, regular hours
 * or after-hours, else closed. Coins trade around the clock. The US calendar is #51's.
 */
function marketState(m: Json, now: number): MarketState {
  if (m.instrumentType === "CRYPTOCURRENCY") return "open";
  const periods = obj(m.currentTradingPeriod);
  const seconds = now / 1000;
  if (within(periods.regular, seconds)) return "open";
  if (within(periods.pre, seconds)) return "pre";
  if (within(periods.post, seconds)) return "after";
  return "closed";
}

/** The long name, else the short one; a coin's without its quote currency (`Bitcoin USD`). */
function name(m: Json): string | undefined {
  let full = text(m.longName, 200) ?? text(m.shortName, 200);
  const currency = text(m.currency, 8);
  if (full !== undefined && m.instrumentType === "CRYPTOCURRENCY" && currency !== undefined) {
    const suffix = ` ${currency}`;
    if (full.endsWith(suffix) && full.length > suffix.length) full = full.slice(0, -suffix.length);
  }
  return full === undefined ? undefined : text(full, MAX_NAME);
}

/** Yahoo's `priceHint`: how many decimals it quotes the price in. */
function decimals(m: Json): number | undefined {
  const hint = num(m.priceHint);
  return hint !== undefined && Number.isInteger(hint) && hint >= 0 && hint <= MAX_DECIMALS
    ? hint
    : undefined;
}

/** A coin pair's base coin: `BTC-USD` → `BTC`; a symbol without a pair stays as it is. */
const coin = (symbol: string): string => symbol.split("-")[0] || symbol;

// ---------- the logo ----------

/** Stocks and ETFs: the open `us-stock-logos` set (docs/logos.md). */
const STOCK_LOGOS = "https://cdn.jsdelivr.net/npm/us-stock-logos/dist/png";
/** Coins: `nvstly/icons`' crypto icons (docs/logos.md). */
const COIN_LOGOS = "https://cdn.jsdelivr.net/gh/nvstly/icons/crypto_icons";
/** A file name both sets could have: letters, digits and dashes, nothing a path treats specially. */
const LOGO_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,19}$/;

/**
 * The logo URL for `symbol`, by Yahoo's `instrumentType`, or `undefined` for none. A stock or ETF
 * keeps its case, with a share class spelled with a dash as the set does (`BRK.B` → `BRK-B`); a coin
 * pair is its base coin (`BTC-USD` → `BTC`). Indexes, futures and the rest get none: they have our
 * own pixel art or the lettermark tile. A symbol neither set has gets a URL that fails, and the
 * core draws the tile.
 */
export function logo(symbol: string, instrumentType: unknown): string | undefined {
  let base: string;
  let name: string;
  if (instrumentType === "EQUITY" || instrumentType === "ETF") {
    base = STOCK_LOGOS;
    name = symbol.replaceAll(".", "-");
  } else if (instrumentType === "CRYPTOCURRENCY") {
    base = COIN_LOGOS;
    name = coin(symbol);
  } else {
    return undefined;
  }
  return LOGO_NAME.test(name) ? `${base}/${name}.png` : undefined;
}

/**
 * The quote in a chart response, or `null` if it has none: an unknown symbol, or no usable price
 * and previous close. A coin (`CRYPTOCURRENCY`) is marked `crypto` and shows its base coin
 * (`BTC-USD` → `BTC`, ADR 0033). The market cap is never filled: the chart meta has none (#270).
 */
export function normalize(raw: unknown, { symbol, now }: Options): Quote | null {
  const m = meta(raw);
  const price = num(m.regularMarketPrice);
  // With a one-day range, the close before the range is the last session's.
  const previousClose = num(m.chartPreviousClose) ?? num(m.previousClose);
  if (price === undefined || previousClose === undefined || price < 0 || previousClose < 0) {
    return null;
  }
  const quoteName = name(m);
  const places = decimals(m);
  const logoUrl = logo(symbol, m.instrumentType);
  const crypto = m.instrumentType === "CRYPTOCURRENCY";
  return {
    symbol: crypto ? coin(symbol) : symbol,
    price,
    previousClose,
    marketState: marketState(m, now),
    ...(quoteName === undefined ? {} : { name: quoteName }),
    url: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`,
    ...(places === undefined ? {} : { decimals: places }),
    ...(logoUrl === undefined ? {} : { logo: logoUrl }),
    ...(crypto ? { crypto } : {}),
  };
}
