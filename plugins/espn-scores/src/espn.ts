// ESPN's site API, one function per endpoint, each returning the raw JSON. The API is
// undocumented, so every bit of parsing is in normalize.ts (README.md); nothing here reads a field.
import type { Http } from "@openticker/plugin-sdk";

/** The sports this plugin knows how to read; each has its own rules in normalize.ts. */
export const SPORTS = ["football", "basketball", "hockey", "baseball", "soccer"] as const;
export type Sport = (typeof SPORTS)[number];

/** One league, as ESPN names it in its URLs: `{ sport: "football", id: "college-football" }`. */
export interface League {
  readonly sport: Sport;
  readonly id: string;
}

const API = "https://site.api.espn.com/apis/site/v2/sports";

/** A league id ESPN uses in a path: `nfl`, `usa.1`, `mens-college-basketball`. */
const LEAGUE_ID = /^[a-z0-9]+([.-][a-z0-9]+)*$/;
const MAX_LEAGUE_ID = 40;

/** Whether `league` is safe to put in a URL path. */
export function isLeague(league: unknown): league is League {
  const { sport, id } = (league ?? {}) as Partial<League>;
  return (
    SPORTS.includes(sport as Sport) &&
    typeof id === "string" &&
    id.length <= MAX_LEAGUE_ID &&
    LEAGUE_ID.test(id)
  );
}

/** A day as ESPN's `dates` parameter takes it. */
const DAY = /^\d{8}$/;

/** The scoreboard's URL: today's board, or the day `date` (`yyyymmdd`) if given. */
export function scoreboardUrl(league: League, date?: string): string {
  const url = `${API}/${league.sport}/${league.id}/scoreboard`;
  if (date === undefined) return url;
  if (!DAY.test(date)) throw new Error(`not a yyyymmdd day: ${JSON.stringify(date)}`);
  return `${url}?dates=${date}`;
}

/** A league's scoreboard: today's games, or the day `date` (`yyyymmdd`). */
export function scoreboard(http: Http, league: League, date?: string): Promise<unknown> {
  return http.getJson(scoreboardUrl(league, date));
}
