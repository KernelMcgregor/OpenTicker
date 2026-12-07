// The US exchange calendar (#51): which session the stock market is in, in New York time, from the
// dated holiday list beside it. No network calendar. Stocks sources pace their reads by it; a
// coin trades round the clock and never follows it.
import type { MarketState } from "./stocks";
import { EARLY_CLOSES, HOLIDAYS } from "./us-market-holidays";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * 60;

/** A trading day's session starts, in minutes after midnight in New York. */
interface Hours {
  readonly pre: number;
  readonly open: number;
  readonly close: number;
  readonly afterEnd: number;
}
const REGULAR: Hours = { pre: 4 * 60, open: 9 * 60 + 30, close: 16 * 60, afterEnd: 20 * 60 };
const EARLY: Hours = { ...REGULAR, close: 13 * 60, afterEnd: 17 * 60 };

const newYork = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  weekday: "short",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** A New York day's hours (`null` when closed all day), and the ms since its midnight. */
type Local = { readonly hours: Hours | null; readonly ms: number };

/** `time` in New York, read from the time-zone database (slow: a third of a millisecond). */
function read(time: number): Local {
  const parts: Record<string, string> = {};
  for (const part of newYork.formatToParts(time)) parts[part.type] = part.value;
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  const weekend = parts.weekday === "Sat" || parts.weekday === "Sun";
  const ms = ((Number(parts.hour) * 60 + Number(parts.minute)) * 60 + Number(parts.second)) * 1000;
  if (weekend || HOLIDAYS.has(day)) return { hours: null, ms };
  return { hours: EARLY_CLOSES.has(day) ? EARLY : REGULAR, ms };
}

/** The UTC hour last read. New York's offset changes only on the hour, so within one it's fixed. */
let last: (Local & { readonly hour: number }) | undefined;

/** `now` in New York. */
function local(now: number): Local {
  const hour = Math.floor(now / HOUR);
  if (last?.hour !== hour) last = { hour, ...read(hour * HOUR) };
  return { hours: last.hours, ms: last.ms + now - hour * HOUR };
}

/**
 * The US stock market's session at `now`: `pre` 4:00–9:30, `open` 9:30–16:00 (13:00 on an early
 * close, with after-hours to 17:00), `after` to 20:00 New York time, else `closed`. Weekends and
 * holidays are closed all day.
 */
export function usMarketSession(now: number): MarketState {
  const { hours, ms } = local(now);
  const minute = ms / MINUTE;
  if (hours === null || minute < hours.pre || minute >= hours.afterEnd) return "closed";
  if (minute < hours.open) return "pre";
  return minute < hours.close ? "open" : "after";
}

/**
 * When the session may next change after `now`: the next 4:00, 9:30, close or after-hours end on
 * a trading day, else the next midnight in New York, where the next day's calendar is read. The
 * midnight that ends a daylight-saving switch day (always a Sunday) is an hour out; the market is
 * closed either side of it.
 */
export function nextSessionChange(now: number): number {
  const { hours, ms } = local(now);
  const starts = hours ? [hours.pre, hours.open, hours.close, hours.afterEnd] : [];
  const next = starts.find((minute) => minute * MINUTE > ms) ?? DAY;
  return now + next * MINUTE - ms;
}
