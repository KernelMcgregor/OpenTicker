import { HttpError, type TickerItem } from "@openticker/plugin-sdk";
import { fakeContext } from "@openticker/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import mlb from "../../../fixtures/espn-scores/mlb-scoreboard-2026-12-06.json" with {
  type: "json",
};
import nfl from "../../../fixtures/espn-scores/nfl-scoreboard-2026-12-06.json" with {
  type: "json",
};
import nhl1205 from "../../../fixtures/espn-scores/nhl-20261205-2026-12-07.json" with {
  type: "json",
};
import nhl1207 from "../../../fixtures/espn-scores/nhl-20261207-2026-12-07.json" with {
  type: "json",
};
import nhl1208 from "../../../fixtures/espn-scores/nhl-20261208-2026-12-07.json" with {
  type: "json",
};
import nhl from "../../../fixtures/espn-scores/nhl-scoreboard-2026-12-06.json" with {
  type: "json",
};
import nhlLive from "../../../fixtures/espn-scores/nhl-scoreboard-live-2026-12-06.json" with {
  type: "json",
};
import manifest from "../plugin.json" with { type: "json" };
import { DayBoards, MAX_REQUESTS, RETRY_MS } from "./days";
import { scoreboardUrl } from "./espn";
import scores, { fetchScores, type ScoresConfig } from "./index";
import { normalize } from "./normalize";
import { GAME_DAY_MS, IDLE_MS, LIVE_MS } from "./refresh";

const NOW = Date.UTC(2026, 11, 6, 18, 0); // 1 pm in New York
const NEW_YORK = "America/New_York";
const NFL = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard";
const NHL = "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard";
const MLB = "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard";
const TODAY_ONLY = { pastDays: 0, futureDays: 0 };
const both: ScoresConfig = {
  leagues: [
    { sport: "football", id: "nfl" },
    { sport: "hockey", id: "nhl" },
  ],
  window: TODAY_ONLY,
};

/** One refresh with fresh memory, in New York. */
const refresh = (ctx: ReturnType<typeof fakeContext>, config: ScoresConfig) =>
  fetchScores(ctx, config, new DayBoards(), NEW_YORK);

describe("espn-scores plugin", () => {
  it("matches its plugin.json: ESPN's hosts only, never faster than 10 s", () => {
    expect(scores.id).toBe(manifest.id);
    expect(manifest.hosts).toEqual(["site.api.espn.com", "a.espncdn.com"]);
    expect(manifest.needsKey).toBe(false);
    expect(manifest.minRefreshMs).toBeGreaterThanOrEqual(10_000);
    expect(manifest.refreshMs).toBeGreaterThanOrEqual(manifest.minRefreshMs);
  });

  it("asks only the declared scores host, one scoreboard per default league", async () => {
    const ctx = fakeContext({ now: NOW });
    await expect(refresh(ctx, manifest.configSchema.default as ScoresConfig)).rejects.toThrow();
    // Every board failed, so the refresh stops before last night's (#248).
    expect(ctx.requests.map((r) => r.url)).toEqual([
      NFL,
      "https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard",
      "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
      "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard",
      NHL,
      MLB,
    ]);
    for (const request of ctx.requests) {
      expect(request.as).toBe("json");
      expect(manifest.hosts).toContain(/^https:\/\/([^/?#]+)/.exec(request.url)?.[1]);
    }
  });

  it("returns every configured league's games, in config order", async () => {
    const ctx = fakeContext({ responses: { [NFL]: nfl, [NHL]: nhl }, now: NOW });
    const { items } = await refresh(ctx, both);
    expect(items).toHaveLength(nfl.events.length + nhl.events.length);
    expect(items[0]).toMatchObject({ kind: "game", league: "NFL", updatedAt: NOW });
    expect(items.at(-1)).toMatchObject({ kind: "game", league: "NHL" });
  });

  // Which games count as today depends on the machine's time zone; these boards don't.
  const nflAndMlb: ScoresConfig = {
    leagues: [
      { sport: "football", id: "nfl" },
      { sport: "baseball", id: "mlb" },
    ],
    window: TODAY_ONLY,
  };

  it("asks for 15 s while a game is live, 30 min with no games today", async () => {
    const live = fakeContext({ responses: { [NFL]: nfl, [MLB]: mlb }, now: NOW });
    expect((await refresh(live, nflAndMlb)).nextRefreshMs).toBe(LIVE_MS);
    const idle = fakeContext({ responses: { [MLB]: mlb }, now: NOW });
    const offSeason: ScoresConfig = {
      leagues: [{ sport: "baseball", id: "mlb" }],
      window: TODAY_ONLY,
    };
    expect((await refresh(idle, offSeason)).nextRefreshMs).toBe(IDLE_MS);
  });

  it("never waits more than 2 min while a league is failing", async () => {
    const ctx = fakeContext({
      responses: { [NFL]: new HttpError("status", "HTTP 503", 503), [MLB]: mlb },
      now: NOW,
    });
    // The failed league may have live games: no dropping to the 30-min pace on what's left.
    expect((await refresh(ctx, nflAndMlb)).nextRefreshMs).toBe(GAME_DAY_MS);
  });

  it("still shows the other leagues when one fails, with a warning", async () => {
    const ctx = fakeContext({
      responses: { [NFL]: new HttpError("status", "HTTP 503", 503), [NHL]: nhl },
      now: NOW,
    });
    const { items } = await refresh(ctx, both);
    expect(items).toHaveLength(nhl.events.length);
    expect(ctx.warnings).toEqual(["nfl: status"]);
  });

  it("fails when every league fails, so the core backs off and keeps the last games", async () => {
    const limited = new HttpError("rate-limited", "HTTP 429", 429, 30_000);
    const ctx = fakeContext({ responses: { [NFL]: limited, [NHL]: limited }, now: NOW });
    await expect(refresh(ctx, both)).rejects.toBe(limited);
  });

  it("fails the whole refresh when ESPN rate-limits any league, so the core backs off", async () => {
    const limited = new HttpError("rate-limited", "HTTP 429", 429, 30_000);
    const ctx = fakeContext({ responses: { [NFL]: nfl, [NHL]: limited }, now: NOW });
    await expect(refresh(ctx, both)).rejects.toBe(limited);
  });

  it("skips leagues it can't put in a URL, and asks for nothing without leagues", async () => {
    const ctx = fakeContext({ responses: { [NHL]: nhl }, now: NOW });
    const config = {
      leagues: [
        { sport: "curling", id: "nfl" },
        { sport: "football", id: "../../v3/nfl" },
        { sport: "football", id: "nfl?x=1" },
        { sport: "hockey", id: "nhl" },
        null,
      ],
      window: TODAY_ONLY,
    } as unknown as ScoresConfig;
    const { items } = await refresh(ctx, config);
    expect(ctx.requests.map((r) => r.url)).toEqual([NHL]);
    expect(items).toHaveLength(nhl.events.length);

    for (const empty of [{ leagues: [] }, {}, null] as unknown as ScoresConfig[]) {
      const idle = fakeContext({ now: NOW });
      expect(await refresh(idle, empty)).toEqual({ items: [] });
      expect(idle.requests).toEqual([]);
    }
  });

  it("asks for one day's board with ESPN's dates parameter", () => {
    expect(scoreboardUrl({ sport: "football", id: "nfl" }, "20261129")).toBe(
      `${NFL}?dates=20261129`,
    );
    expect(() => scoreboardUrl({ sport: "football", id: "nfl" }, "2026-11-29&x")).toThrow();
  });
});

/** The game items' short names (`SJ @ PIT`), in the order sent. */
const names = (items: readonly TickerItem[]) =>
  items.map((item) =>
    item.kind === "game" ? `${item.away.abbreviation} @ ${item.home.abbreviation}` : item.id,
  );
const NHL_ONLY: ScoresConfig = { leagues: [{ sport: "hockey", id: "nhl" }] };
const MORNING = Date.UTC(2026, 11, 6, 13, 0); // 8 am in New York
const normalized = (board: unknown) =>
  normalize(board, { league: { sport: "hockey", id: "nhl" }, now: MORNING });

describe("last night's finals (#248)", () => {
  const responses = { [NHL]: nhl, [`${NHL}?dates=20261205`]: nhl1205 };

  it("reads yesterday's board once each morning, and shows it before today's games", async () => {
    const boards = new DayBoards();
    // 4:30 am: last night may not be over yet; only today's board.
    const early = fakeContext({ responses, now: Date.UTC(2026, 11, 6, 9, 30) });
    expect(names((await fetchScores(early, NHL_ONLY, boards, NEW_YORK)).items)).toEqual(
      names(normalized(nhl)),
    );
    expect(early.requests.map((r) => r.url)).toEqual([NHL]);

    const morning = fakeContext({ responses, now: MORNING });
    const { items, nextRefreshMs } = await fetchScores(morning, NHL_ONLY, boards, NEW_YORK);
    expect(morning.requests.map((r) => r.url)).toEqual([NHL, `${NHL}?dates=20261205`]);
    expect(items).toHaveLength(nhl1205.events.length + nhl.events.length);
    // By start time: last night's 12 finals, then today's games.
    expect(items[0]).toMatchObject({
      kind: "game",
      state: "post",
      startTime: "2026-12-05T18:00:00.000Z",
    });
    expect(items.at(-1)).toMatchObject({ kind: "game", state: "pre" });
    // Finals never set the pace: still today's 2 min.
    expect(nextRefreshMs).toBe(GAME_DAY_MS);

    // Later that day: the finals stay, from memory.
    const later = fakeContext({ responses, now: MORNING + 30 * 60_000 });
    expect((await fetchScores(later, NHL_ONLY, boards, NEW_YORK)).items).toHaveLength(items.length);
    expect(later.requests.map((r) => r.url)).toEqual([NHL]);
  });

  it("drops them once the league's first game today has started", async () => {
    const ctx = fakeContext({ responses: { ...responses, [NHL]: nhlLive }, now: MORNING });
    const { items } = await fetchScores(ctx, NHL_ONLY, new DayBoards(), NEW_YORK);
    expect(names(items).sort()).toEqual(names(normalized(nhlLive)).sort());
  });

  it("reads the new yesterday the next morning", async () => {
    const boards = new DayBoards();
    await fetchScores(fakeContext({ responses, now: MORNING }), NHL_ONLY, boards, NEW_YORK);
    const next = fakeContext({
      responses: { [NHL]: nhl1207, [`${NHL}?dates=20261206`]: nhl },
      now: MORNING + 24 * 3_600_000,
    });
    await fetchScores(next, NHL_ONLY, boards, NEW_YORK);
    expect(next.requests.map((r) => r.url)).toEqual([NHL, `${NHL}?dates=20261206`]);
  });

  it("warns, and asks again 30 min later, when yesterday's board fails", async () => {
    const boards = new DayBoards();
    const failing = {
      [NHL]: nhl,
      [`${NHL}?dates=20261205`]: new HttpError("status", "HTTP 503", 503),
    };
    const first = fakeContext({ responses: failing, now: MORNING });
    const { items, nextRefreshMs } = await fetchScores(first, NHL_ONLY, boards, NEW_YORK);
    expect(items).toHaveLength(nhl.events.length);
    expect(first.warnings).toEqual(["nhl 20261205: status"]);
    // Today's board was read, so the pace is today's.
    expect(nextRefreshMs).toBe(GAME_DAY_MS);
    const second = fakeContext({ responses: failing, now: MORNING + 120_000 });
    await fetchScores(second, NHL_ONLY, boards, NEW_YORK);
    expect(second.requests.map((r) => r.url)).toEqual([NHL]);
    const retry = fakeContext({ responses, now: MORNING + RETRY_MS });
    expect((await fetchScores(retry, NHL_ONLY, boards, NEW_YORK)).items).toHaveLength(
      nhl1205.events.length + nhl.events.length,
    );
    expect(retry.requests.map((r) => r.url)).toEqual([NHL, `${NHL}?dates=20261205`]);
  });

  it("counts days in ESPN's time, wherever the user is", async () => {
    // 5 am Dec 7 in Paris is 11 pm Dec 6 in New York: ESPN's Dec 6 is still being played, so
    // yesterday is Dec 5, not Dec 6.
    const paris = fakeContext({ responses, now: Date.UTC(2026, 11, 7, 4, 0) });
    await fetchScores(paris, NHL_ONLY, new DayBoards(), "Europe/Paris");
    expect(paris.requests.map((r) => r.url)).toEqual([NHL, `${NHL}?dates=20261205`]);
    // 8 am in Sydney is 4 pm the day before in New York: yesterday is ESPN's Dec 5, not Dec 6.
    const sydney = fakeContext({ responses, now: Date.UTC(2026, 11, 6, 21, 0) });
    await fetchScores(sydney, NHL_ONLY, new DayBoards(), "Australia/Sydney");
    expect(sydney.requests.map((r) => r.url)).toEqual([NHL, `${NHL}?dates=20261205`]);
  });

  it("keeps only a past day's finals, never a game as it stood", async () => {
    // Yesterday's board as ESPN might still send it: the first game live, the second to play.
    const stale = JSON.parse(JSON.stringify(nhl1205));
    for (const [i, state] of ["in", "pre"].entries()) {
      const event = stale.events[i];
      for (const status of [event.status, event.competitions[0].status])
        status.type = { ...status.type, state, completed: false, name: "STATUS_IN_PROGRESS" };
    }
    const ctx = fakeContext({
      responses: { [NHL]: nhl, [`${NHL}?dates=20261205`]: stale },
      now: MORNING,
    });
    const { items } = await fetchScores(ctx, NHL_ONLY, new DayBoards(), NEW_YORK);
    expect(items).toHaveLength(nhl1205.events.length - 2 + nhl.events.length);
  });

  it("fails the refresh, and asks again next time, when ESPN rate-limits yesterday's board", async () => {
    const boards = new DayBoards();
    const limited = new HttpError("rate-limited", "HTTP 429", 429, 30_000);
    const ctx = fakeContext({
      responses: { [NHL]: nhl, [`${NHL}?dates=20261205`]: limited },
      now: MORNING,
    });
    await expect(fetchScores(ctx, NHL_ONLY, boards, NEW_YORK)).rejects.toBe(limited);
    const again = fakeContext({ responses, now: MORNING + 60_000 });
    await fetchScores(again, NHL_ONLY, boards, NEW_YORK);
    expect(again.requests.map((r) => r.url)).toEqual([NHL, `${NHL}?dates=20261205`]);
  });
});

describe("the day window (#264)", () => {
  const responses = {
    [NHL]: nhl,
    [`${NHL}?dates=20261205`]: nhl1205,
    [`${NHL}?dates=20261207`]: nhl1207,
    [`${NHL}?dates=20261208`]: nhl1208,
  };
  const window: ScoresConfig = { ...NHL_ONLY, window: { pastDays: 1, futureDays: 2 } };

  it("shows last night, today and the next days, each read once a day", async () => {
    const boards = new DayBoards();
    const ctx = fakeContext({ responses, now: MORNING });
    const { items, nextRefreshMs } = await fetchScores(ctx, window, boards, NEW_YORK);
    expect(ctx.requests.map((r) => r.url)).toEqual([
      NHL,
      `${NHL}?dates=20261205`,
      `${NHL}?dates=20261207`,
      `${NHL}?dates=20261208`,
    ]);
    const days = [nhl1205, nhl, nhl1207, nhl1208];
    expect(items).toHaveLength(days.reduce((n, day) => n + day.events.length, 0));
    // In start-time order across the days.
    const starts = items.map((item) => (item.kind === "game" ? Date.parse(item.startTime) : 0));
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    // Tomorrow's games don't speed today up.
    expect(nextRefreshMs).toBe(GAME_DAY_MS);

    const again = fakeContext({ responses, now: MORNING + 15_000 });
    await fetchScores(again, window, boards, NEW_YORK);
    expect(again.requests.map((r) => r.url)).toEqual([NHL]);
  });

  it("keeps the channel order across days: a followed team's games first, live next", async () => {
    const ctx = fakeContext({ responses: { ...responses, [NHL]: nhlLive }, now: MORNING });
    const { items } = await fetchScores(
      ctx,
      { ...window, myTeams: ["nyr"] },
      new DayBoards(),
      NEW_YORK,
    );
    const nyr = names(items).filter((name) => /\bNYR\b/.test(name));
    expect(nyr.length).toBeGreaterThan(0);
    expect(names(items).slice(0, nyr.length)).toEqual(nyr);
    // Today's first game is live, so last night's finals are gone and the live game is next.
    expect(items[nyr.length]).toMatchObject({ kind: "game", state: "in" });
    expect(
      items.some((item) => item.kind === "game" && item.startTime.startsWith("2026-12-05")),
    ).toBe(false);
  });

  it("reads only today with a zero window", async () => {
    const ctx = fakeContext({ responses, now: MORNING });
    await fetchScores(
      ctx,
      { ...NHL_ONLY, window: { pastDays: 0, futureDays: 0 } },
      new DayBoards(),
      NEW_YORK,
    );
    expect(ctx.requests.map((r) => r.url)).toEqual([NHL]);
  });

  it("makes at most 15 requests a refresh, and comes back in 2 min for the rest", async () => {
    const ids = ["nhl", "a", "b", "c", "d", "e", "f", "g", "h", "i"];
    const leagues = ids.map((id) => ({ sport: "hockey", id }) as const);
    const url = (id: string) =>
      `https://site.api.espn.com/apis/site/v2/sports/hockey/${id}/scoreboard`;
    // Every league's board, any day, is the Dec 6 board.
    const all: Record<string, unknown> = {};
    for (const id of ids) {
      all[url(id)] = nhl;
      for (const day of ["20261204", "20261205", "20261207", "20261208", "20261209"])
        all[`${url(id)}?dates=${day}`] = nhl1208;
    }
    const config: ScoresConfig = { leagues, window: { pastDays: 2, futureDays: 3 } };
    const boards = new DayBoards();
    let extra = 0;
    for (let refresh = 0; extra < ids.length * 5; refresh++) {
      expect(refresh).toBeLessThan(10);
      const ctx = fakeContext({ responses: all, now: MORNING + refresh * GAME_DAY_MS });
      const { nextRefreshMs } = await fetchScores(ctx, config, boards, NEW_YORK);
      expect(ctx.requests.length).toBeLessThanOrEqual(MAX_REQUESTS);
      // Today's boards come first.
      expect(ctx.requests.slice(0, ids.length).every((r) => !r.url.includes("?"))).toBe(true);
      extra += ctx.requests.length - ids.length;
      if (extra < ids.length * 5) expect(nextRefreshMs).toBeLessThanOrEqual(GAME_DAY_MS);
    }
    expect(extra).toBe(ids.length * 5);
  });
});

describe("my teams only (#266)", () => {
  const nflOnly: ScoresConfig = { leagues: [{ sport: "football", id: "nfl" }], window: TODAY_ONLY };

  it("sends only followed teams' games when on, every game when off", async () => {
    const on = await refresh(fakeContext({ responses: { [NFL]: nfl }, now: NOW }), {
      ...nflOnly,
      myTeams: ["mia", "nfl:det"],
      myTeamsOnly: true,
    });
    expect(names(on.items)).toEqual(["DET @ ATL", "MIA @ DEN"]);
    const off = await refresh(fakeContext({ responses: { [NFL]: nfl }, now: NOW }), {
      ...nflOnly,
      myTeams: ["mia", "nfl:det"],
      myTeamsOnly: false,
    });
    expect(off.items).toHaveLength(nfl.events.length);
  });

  it("sends nothing for a league without a followed game, and nothing without myTeams", async () => {
    const ctx = fakeContext({ responses: { [NFL]: nfl, [NHL]: nhl }, now: NOW });
    const { items } = await refresh(ctx, { ...both, myTeams: ["mia"], myTeamsOnly: true });
    expect(names(items)).toEqual(["MIA @ DEN"]);
    const none = fakeContext({ responses: { [NFL]: nfl }, now: NOW });
    expect((await refresh(none, { ...nflOnly, myTeamsOnly: true })).items).toEqual([]);
  });

  it("paces by the games sent: an unfollowed live game doesn't speed it up", async () => {
    const ctx = fakeContext({ responses: { [NFL]: nfl }, now: NOW });
    // Miami kicks off at 21:05Z, 3 hours away; the live early games aren't sent.
    const { nextRefreshMs } = await refresh(ctx, {
      ...nflOnly,
      myTeams: ["mia"],
      myTeamsOnly: true,
    });
    expect(nextRefreshMs).toBe(GAME_DAY_MS);
  });
});
