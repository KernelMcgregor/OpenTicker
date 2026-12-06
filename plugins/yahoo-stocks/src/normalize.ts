// Pure: one Yahoo v8 chart response in, one quote out, from `chart.result[0].meta`. The endpoint is
// unofficial, so every field it sends is read here and nowhere else (README.md), and anything
// missing or odd drops that field, or the quote, rather than throwing.
import type { MarketState, Quote } from "@openticker/plugin-sdk/stocks";

export interface Options {
  /** The symbol asked for; the quote keeps it, whatever the response calls itself. */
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

/**
 * The quote in a chart response, or `null` if it has none: an unknown symbol, or no usable price
 * and previous close. The market cap is never filled: the chart meta has none (#270).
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
  return {
    symbol,
    price,
    previousClose,
    marketState: marketState(m, now),
    ...(quoteName === undefined ? {} : { name: quoteName }),
    url: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`,
    ...(places === undefined ? {} : { decimals: places }),
  };
}
