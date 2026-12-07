// Adaptive refresh (data-sources.md, "Refresh policy"): how soon to read the boards again, from the
// games just read. The core clamps the answer to plugin.json's minRefreshMs, backs off on 429 / 5xx
// and keeps ESPN to 1 request a second; this only says what the games call for.
import type { TickerItem } from "@openticker/plugin-sdk";

/** A followed game is live, or about to start. */
export const LIVE_MS = 15_000;
/** A game day with nothing live and a game still to start. */
export const GAME_DAY_MS = 2 * 60_000;
/** No games left to play today. */
export const IDLE_MS = 30 * 60_000;
/** How long before a start the live pace begins. */
const LEAD_MS = 10 * 60_000;
/** How long a game may stay `pre` past its start (a delay) before it stops counting as starting. */
const LATE_MS = 60 * 60_000;

/** One formatter per time zone: building one costs far more than using it. */
const dayFormats = new Map<string | undefined, Intl.DateTimeFormat>();

/** Formats a time as its `yyyy-mm-dd` day in `timeZone`. */
function dayFormat(timeZone: string | undefined): Intl.DateTimeFormat {
  let format = dayFormats.get(timeZone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dayFormats.set(timeZone, format);
  }
  return format;
}

/**
 * The wait before the next refresh for these games at `now`: 15 s while any is live or within
 * 10 min of its start, 2 min if any still to start (`pre`) starts today, else 30 min: a day
 * whose games are all final slows down (ADR 0034). A slower wait is cut short to end
 * when the next game's 10-minute window opens. "Today" is the local day in `timeZone` (the
 * system's by default). Every game on a configured league's board counts, followed team or not,
 * since each is on screen (ADR 0032); a postponed, suspended or canceled game counts for nothing.
 */
export function nextRefreshMs(
  items: readonly TickerItem[],
  now: number,
  timeZone?: string,
): number {
  const day = dayFormat(timeZone);
  const today = day.format(now);
  let wait = IDLE_MS;
  for (const item of items) {
    // A game not played as scheduled (ADR 0030) is neither live nor a reason to look again soon.
    if (item.kind !== "game" || item.statusLabel !== undefined) continue;
    if (item.state === "in") return LIVE_MS;
    const start = Date.parse(item.startTime);
    if (Number.isNaN(start)) continue;
    if (item.state !== "pre") continue;
    const opens = start - LEAD_MS;
    if (opens <= now && now < start + LATE_MS) return LIVE_MS;
    if (opens > now) wait = Math.min(wait, opens - now);
    // Finals rarely change: only a game still to play keeps the game-day pace (ADR 0034).
    if (day.format(start) === today) wait = Math.min(wait, GAME_DAY_MS);
  }
  return Math.max(wait, LIVE_MS);
}
