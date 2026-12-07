// The days a league's channel shows besides today (#264, #248): last night's finals and the next
// days' games. ESPN's scoreboard takes one day per request (it answers a `dates` range with a
// 400), so each extra day is read once per day (ESPN's) and kept here, not on every refresh.
import type { TickerItem } from "@openticker/plugin-sdk";
import type { League } from "./espn";

/** The most past and future days, as in plugin.json's `window`. */
export const MAX_PAST_DAYS = 2;
export const MAX_FUTURE_DAYS = 3;
/**
 * ESPN's day: its default board and its `dates` days follow US Eastern time, so the window's days
 * do too, wherever the user is. Counted locally, "yesterday" in Paris at 5 am would be ESPN's day
 * still being played, and in Sydney ESPN's today.
 */
export const ESPN_ZONE = "America/New_York";
/** Past days are read from this hour on (ESPN's time), once last night's games are over. */
export const MORNING_HOUR = 5;
/**
 * The most requests in one refresh, today's boards first: at ESPN's 1 a second the last starts
 * about 14 s in, and with the core's 10 s request timeout ends well inside its 30 s fetch timeout.
 * Extra days beyond it wait for the next refresh.
 */
export const MAX_REQUESTS = 15;
/** How long a day whose board failed waits before it's asked for again. */
export const RETRY_MS = 30 * 60_000;

/** How many days before and after today a league's channel shows. */
export interface DayWindow {
  readonly pastDays: number;
  readonly futureDays: number;
}

/** Without a `window`: last night's finals and today's games (#248). */
const DEFAULT_WINDOW: DayWindow = { pastDays: 1, futureDays: 0 };

const days = (value: unknown, fallback: number, max: number) =>
  typeof value === "number" && Number.isInteger(value)
    ? Math.min(Math.max(value, 0), max)
    : fallback;

/** `config.window`, each missing or odd field at its default, each kept within its bounds. */
export function dayWindow(value: unknown): DayWindow {
  const { pastDays, futureDays } = (value ?? {}) as Partial<Record<keyof DayWindow, unknown>>;
  return {
    pastDays: days(pastDays, DEFAULT_WINDOW.pastDays, MAX_PAST_DAYS),
    futureDays: days(futureDays, DEFAULT_WINDOW.futureDays, MAX_FUTURE_DAYS),
  };
}

/** One formatter per time zone: building one costs far more than using it. */
const formats = new Map<string | undefined, Intl.DateTimeFormat>();

function parts(time: number, timeZone: string | undefined) {
  let format = formats.get(timeZone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    });
    formats.set(timeZone, format);
  }
  const part = (type: string) => format.formatToParts(time).find((p) => p.type === type)?.value;
  return { day: `${part("year")}${part("month")}${part("day")}`, hour: Number(part("hour")) };
}

/** The local day of `time` in `timeZone` (the system's by default), as `yyyymmdd`. */
export function localDay(time: number, timeZone?: string): string {
  return parts(time, timeZone).day;
}

/** The `yyyymmdd` day `n` days after `day` (before it, for a negative `n`). */
export function addDays(day: string, n: number): string {
  const date = new Date(
    Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6)) + n),
  );
  return date.toISOString().slice(0, 10).replaceAll("-", "");
}

/**
 * Today and the extra days to show at `now`: the past ones nearest first, and only from
 * {@link MORNING_HOUR}, so a game still being played last night is never kept as it stood.
 */
export function windowDays(
  window: DayWindow,
  now: number,
  timeZone?: string,
): { today: string; past: string[]; future: string[] } {
  const { day: today, hour } = parts(now, timeZone);
  const past = hour < MORNING_HOUR ? 0 : window.pastDays;
  return {
    today,
    past: Array.from({ length: past }, (_, i) => addDays(today, -(i + 1))),
    future: Array.from({ length: window.futureDays }, (_, i) => addDays(today, i + 1)),
  };
}

/** Whether `item` is a game played as scheduled that started on `today` (in `timeZone`). */
export function startedOn(item: TickerItem, today: string, timeZone?: string): boolean {
  if (item.kind !== "game" || item.statusLabel !== undefined || item.state === "pre") return false;
  const start = Date.parse(item.startTime);
  return !Number.isNaN(start) && localDay(start, timeZone) === today;
}

/**
 * Whether a past day's `item` is settled: a final, or a game not played as scheduled. Anything
 * else (a game ESPN still has live or to start) would be kept as it stood, so it's left out.
 */
export const settled = (item: TickerItem) =>
  item.kind === "game" && (item.state === "post" || item.statusLabel !== undefined);

interface Board {
  readonly readOn: string;
  readonly items: readonly TickerItem[];
  /** For a board that failed: when to ask for it again. */
  readonly retryAt?: number;
}

/** Extra days' games by league and day, each kept for the day it was read on. */
export class DayBoards {
  private readonly boards = new Map<string, Board>();

  private static key(league: League, day: string) {
    return `${league.sport}/${league.id}/${day}`;
  }

  /** `league`'s games on `day`, if read on `today` (none for a board that failed). */
  get(league: League, day: string, today: string): readonly TickerItem[] | undefined {
    const board = this.boards.get(DayBoards.key(league, day));
    return board?.readOn === today ? board.items : undefined;
  }

  /** Whether `league`'s board for `day` should be read at `now`: not read today, or failed a while ago. */
  due(league: League, day: string, today: string, now: number): boolean {
    const board = this.boards.get(DayBoards.key(league, day));
    return board?.readOn !== today || (board.retryAt !== undefined && now >= board.retryAt);
  }

  set(league: League, day: string, today: string, items: readonly TickerItem[]): void {
    this.boards.set(DayBoards.key(league, day), { readOn: today, items });
  }

  /** Records a failed read: nothing to show, asked for again after {@link RETRY_MS}. */
  fail(league: League, day: string, today: string, now: number): void {
    this.boards.set(DayBoards.key(league, day), {
      readOn: today,
      items: [],
      retryAt: now + RETRY_MS,
    });
  }

  /** Forgets every board for a day not in `days`. */
  keep(days: readonly string[]): void {
    for (const key of this.boards.keys()) {
      if (!days.includes(key.slice(key.lastIndexOf("/") + 1))) this.boards.delete(key);
    }
  }
}
