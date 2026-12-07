// The scores plugin: each configured league's ESPN scoreboard, turned into game items with ESPN's
// line. Hosts and refresh intervals are in plugin.json; the core keeps ESPN to 1 request a second.
import {
  defineSource,
  type FetchResult,
  HttpError,
  isHttpError,
  type SourceContext,
  type TickerItem,
} from "@openticker/plugin-sdk";
import {
  DayBoards,
  type DayWindow,
  dayWindow,
  ESPN_ZONE,
  MAX_REQUESTS,
  settled,
  startedOn,
  windowDays,
} from "./days";
import { isLeague, type League, scoreboard } from "./espn";
import { normalize } from "./normalize";
import { channelOrder, isFollowed, myTeams } from "./order";
import { GAME_DAY_MS, nextRefreshMs } from "./refresh";

export interface ScoresConfig {
  readonly leagues: readonly League[];
  /**
   * Followed teams' abbreviations, bare (`"nyg"`, in every league) or scoped to a league id
   * (`"nfl:nyg"`): their games lead their league's channel.
   */
  readonly myTeams?: readonly string[];
  /** Send only games with a followed team (#266). */
  readonly myTeamsOnly?: boolean;
  /** Days shown before and after today (#264); last night and today without it. */
  readonly window?: Partial<DayWindow>;
}

/**
 * The most leagues read per refresh. At ESPN's 1 request a second the last one starts about 10 s
 * in, well inside the core's 30 s fetch timeout.
 */
export const MAX_LEAGUES = 10;

const rateLimited = (outcome: PromiseSettledResult<unknown>) =>
  outcome.status === "rejected" &&
  isHttpError(outcome.reason) &&
  outcome.reason.kind === "rate-limited";

const failure = (reason: unknown) => (isHttpError(reason) ? reason.kind : "failed");

/**
 * One refresh: today's board for every league, then the window's other days not read yet today
 * (kept in `boards`). `timeZone` sets the local day for the refresh pace (the system's by
 * default); the window's days are ESPN's ({@link ESPN_ZONE}).
 */
export async function fetchScores(
  ctx: SourceContext,
  config: ScoresConfig,
  boards: DayBoards,
  timeZone?: string,
): Promise<FetchResult> {
  const leagues = (Array.isArray(config?.leagues) ? config.leagues : [])
    .filter(isLeague)
    .slice(0, MAX_LEAGUES);
  if (leagues.length === 0) return { items: [] };
  const now = ctx.now();
  // Today's boards first, so the live ones never wait behind other days at ESPN's 1 a second.
  const todays = await Promise.allSettled(leagues.map((league) => scoreboard(ctx.http, league)));
  // Every league failed: fail the refresh, so the core backs off and keeps the last games.
  if (todays.every((s) => s.status === "rejected")) {
    const first = todays[0] as PromiseRejectedResult;
    throw first.reason ?? new HttpError("network", "no scoreboard could be read");
  }
  // Every league is on one host, so a 429 on one is a 429 for all: fail the refresh, so the core
  // backs off (and honours Retry-After) instead of polling on at the usual pace.
  const limited = todays.find(rateLimited) as PromiseRejectedResult | undefined;
  if (limited) throw limited.reason;

  const { today, past, future } = windowDays(dayWindow(config?.window), now, ESPN_ZONE);
  boards.keep([...past, ...future]);
  const due = leagues.flatMap((league) =>
    [...past, ...future]
      .filter((day) => boards.due(league, day, today, now))
      .map((day) => ({ league, day })),
  );
  const reading = due.slice(0, Math.max(0, MAX_REQUESTS - leagues.length));
  const extras = await Promise.allSettled(
    reading.map(({ league, day }) => scoreboard(ctx.http, league, day)),
  );
  // Kept before a 429 is rethrown, so a day read is never asked for twice.
  extras.forEach((outcome, i) => {
    const { league, day } = reading[i] as (typeof reading)[number];
    if (outcome.status === "fulfilled") {
      const items = normalize(outcome.value, { league, now });
      // A past day shows its finals only: a game ESPN still had live would stay as it stood.
      boards.set(league, day, today, past.includes(day) ? items.filter(settled) : items);
    } else if (!rateLimited(outcome)) {
      ctx.log.warn(`${league.id} ${day}: ${failure(outcome.reason)}`);
      boards.fail(league, day, today, now);
    }
  });
  const limitedDay = extras.find(rateLimited) as PromiseRejectedResult | undefined;
  if (limitedDay) throw limitedDay.reason;

  const followed = myTeams(config?.myTeams);
  const onlyMine = config?.myTeamsOnly === true;
  const paced: TickerItem[] = [];
  // League by league in config order, so the board plays them as channels in that order (each
  // item's `group` is its league), each in channel order.
  const items = todays.flatMap((outcome, i) => {
    const league = leagues[i] as League;
    if (outcome.status === "rejected") ctx.log.warn(`${league.id}: ${failure(outcome.reason)}`);
    const current = outcome.status === "fulfilled" ? normalize(outcome.value, { league, now }) : [];
    const extra = (days: string[]) => days.flatMap((day) => boards.get(league, day, today) ?? []);
    // Past days' finals show until the league's first game of the day starts (#248).
    const started = current.some((item) => startedOn(item, today, ESPN_ZONE));
    const earlier = started ? [] : extra(past);
    // Today's board wins where a day's board has the same game (football's board is the week).
    const byId = new Map<string, TickerItem>();
    for (const item of [...current, ...extra(future), ...earlier])
      if (!byId.has(item.id)) byId.set(item.id, item);
    const games = [...byId.values()];
    const sent = onlyMine ? games.filter((item) => isFollowed(item, followed, league.id)) : games;
    // Past days' games are as they ended: they never set the pace.
    const ended = new Set(earlier);
    paced.push(...sent.filter((item) => !ended.has(item)));
    return channelOrder(sent, followed, league.id);
  });
  // Live games speed the next refresh up, a day without games slows it down. A skipped league
  // may have live games of its own, and extra days left to read should come in soon, so either
  // holds the wait to the game-day pace at most.
  const next = nextRefreshMs(paced, now, timeZone);
  const failing = todays.some((s) => s.status === "rejected");
  const behind = due.length > reading.length;
  return { items, nextRefreshMs: failing || behind ? Math.min(next, GAME_DAY_MS) : next };
}

/** Extra days read, for as long as the plugin worker runs. */
const boards = new DayBoards();

export default defineSource<ScoresConfig>({
  id: "espn-scores",
  fetch: (ctx, config) => fetchScores(ctx, config, boards),
});
