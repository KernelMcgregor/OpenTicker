// The scores plugin: each configured league's ESPN scoreboard, turned into game items with ESPN's
// line. Hosts and refresh intervals are in plugin.json; the core keeps ESPN to 1 request a second.
import { defineSource, HttpError, isHttpError } from "@openticker/plugin-sdk";
import { isLeague, type League, scoreboard } from "./espn";
import { normalize } from "./normalize";
import { channelOrder, myTeams } from "./order";
import { GAME_DAY_MS, nextRefreshMs } from "./refresh";

export interface ScoresConfig {
  readonly leagues: readonly League[];
  /**
   * Followed teams' abbreviations, bare (`"nyg"`, in every league) or scoped to a league id
   * (`"nfl:nyg"`): their games lead their league's channel.
   */
  readonly myTeams?: readonly string[];
}

/**
 * The most leagues read per refresh. At ESPN's 1 request a second the last one starts about 10 s
 * in, well inside the core's 30 s fetch timeout.
 */
export const MAX_LEAGUES = 10;

export default defineSource<ScoresConfig>({
  id: "espn-scores",
  async fetch(ctx, config) {
    const leagues = (Array.isArray(config?.leagues) ? config.leagues : [])
      .filter(isLeague)
      .slice(0, MAX_LEAGUES);
    if (leagues.length === 0) return { items: [] };
    const settled = await Promise.allSettled(leagues.map((league) => scoreboard(ctx.http, league)));
    // Every league failed: fail the refresh, so the core backs off and keeps the last games.
    if (settled.every((s) => s.status === "rejected")) {
      const first = settled[0] as PromiseRejectedResult;
      throw first.reason ?? new HttpError("network", "no scoreboard could be read");
    }
    // Every league is on one host, so a 429 on one is a 429 for all: fail the refresh, so the core
    // backs off (and honours Retry-After) instead of polling on at the usual pace.
    for (const outcome of settled) {
      if (
        outcome.status === "rejected" &&
        isHttpError(outcome.reason) &&
        outcome.reason.kind === "rate-limited"
      )
        throw outcome.reason;
    }
    const now = ctx.now();
    const followed = myTeams(config?.myTeams);
    // League by league in config order, so the board plays them as channels in that order (each
    // item's `group` is its league), each in channel order.
    const items = settled.flatMap((outcome, i) => {
      const league = leagues[i] as League;
      if (outcome.status === "fulfilled")
        return channelOrder(normalize(outcome.value, { league, now }), followed, league.id);
      ctx.log.warn(`${league.id}: ${isHttpError(outcome.reason) ? outcome.reason.kind : "failed"}`);
      return [];
    });
    // Live games speed the next refresh up, a day without games slows it down. A skipped league
    // may have live games of its own, so it holds the wait to the game-day pace at most.
    const next = nextRefreshMs(items, now);
    const failing = settled.some((s) => s.status === "rejected");
    return { items, nextRefreshMs: failing ? Math.min(next, GAME_DAY_MS) : next };
  },
});
