// The order of a league's games on its channel (#236): games with a followed team first, then
// live games, then the rest by start time. Followed games keep the same order among themselves.
import type { TickerItem } from "@openticker/plugin-sdk";

/** The most followed teams read from config. */
export const MAX_MY_TEAMS = 50;

/** A followed team: an abbreviation, optionally scoped to an ESPN league id (`nfl:mia`). */
const TEAM = /^(?:([a-z0-9]+(?:[.-][a-z0-9]+)*):)?([a-z0-9]{1,6})$/i;
/** The longest league id (plugin.json's `leagues[].id`). */
const MAX_LEAGUE = 40;

/** The key a team is followed under: `ABBR` in every league, `league:ABBR` in one (#265). */
const key = (abbreviation: string, league?: string) =>
  league === undefined
    ? abbreviation.toUpperCase()
    : `${league.toLowerCase()}:${abbreviation.toUpperCase()}`;

/**
 * `config.myTeams` as keys: a bare abbreviation (`"mia"`) follows that abbreviation in every
 * league, a scoped one (`"nfl:mia"`) only in that league. Anything else is dropped.
 */
export function myTeams(value: unknown): ReadonlySet<string> {
  const list = Array.isArray(value) ? value.slice(0, MAX_MY_TEAMS) : [];
  const keys = new Set<string>();
  for (const team of list) {
    const match = typeof team === "string" ? TEAM.exec(team) : null;
    if (match && (match[1]?.length ?? 0) <= MAX_LEAGUE) keys.add(key(match[2] as string, match[1]));
  }
  return keys;
}

/** Whether `followed` follows the team `abbreviation` in `league`. */
const follows = (followed: ReadonlySet<string>, abbreviation: string, league: string) =>
  followed.has(key(abbreviation)) || followed.has(key(abbreviation, league));

/** Whether `item` is a game with a team `followed` in `league` (an ESPN league id). */
export function isFollowed(item: TickerItem, followed: ReadonlySet<string>, league: string) {
  return (
    item.kind === "game" &&
    (follows(followed, item.home.abbreviation, league) ||
      follows(followed, item.away.abbreviation, league))
  );
}

/** Lower ranks play first: a followed team's game, then a live one, then the rest. */
function rank(item: TickerItem, followed: ReadonlySet<string>, league: string): number {
  if (item.kind !== "game") return 3; // only games come from ESPN; anything else goes last
  const mine = isFollowed(item, followed, league);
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
 * each by start time (a game without one last). Stable, so ESPN's order breaks ties. `league` is
 * the ESPN league id the games are from, for teams followed in one league.
 */
export function channelOrder(
  items: readonly TickerItem[],
  followed: ReadonlySet<string>,
  league: string,
): TickerItem[] {
  return items
    .map((item, i) => ({ item, i, rank: rank(item, followed, league), start: start(item) }))
    .sort((a, b) => a.rank - b.rank || a.start - b.start || a.i - b.i)
    .map(({ item }) => item);
}
