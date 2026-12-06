// The order of a league's games on its channel (#236): games with a followed team first, then
// live games, then the rest by start time. Followed games keep the same order among themselves.
import type { TickerItem } from "@openticker/plugin-sdk";

/** The most followed teams read from config. */
export const MAX_MY_TEAMS = 50;

/** `config.myTeams` as upper-case abbreviations: anything that isn't a short string is dropped. */
export function myTeams(value: unknown): ReadonlySet<string> {
  const list = Array.isArray(value) ? value.slice(0, MAX_MY_TEAMS) : [];
  return new Set(
    list
      .filter((team): team is string => typeof team === "string" && /^[A-Za-z0-9]{1,6}$/.test(team))
      .map((team) => team.toUpperCase()),
  );
}

/** Lower ranks play first: a followed team's game, then a live one, then the rest. */
function rank(item: TickerItem, followed: ReadonlySet<string>): number {
  if (item.kind !== "game") return 3; // only games come from ESPN; anything else goes last
  const mine =
    followed.has(item.home.abbreviation.toUpperCase()) ||
    followed.has(item.away.abbreviation.toUpperCase());
  // A postponed or canceled game (ADR 0030) is never live, whatever state ESPN left it in.
  const live = item.state === "in" && item.statusLabel === undefined;
  return (mine ? 0 : 2) + (live ? 0 : 1);
}

const start = (item: TickerItem) => {
  const time = item.kind === "game" ? Date.parse(item.startTime) : Number.NaN;
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
};

/**
 * One league's games in channel order: followed teams' games, then live games, then the rest,
 * each by start time (a game without one last). Stable, so ESPN's order breaks ties.
 */
export function channelOrder(
  items: readonly TickerItem[],
  followed: ReadonlySet<string>,
): TickerItem[] {
  return items
    .map((item, i) => ({ item, i, rank: rank(item, followed), start: start(item) }))
    .sort((a, b) => a.rank - b.rank || a.start - b.start || a.i - b.i)
    .map(({ item }) => item);
}
