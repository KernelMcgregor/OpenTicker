import type { TickerItem } from "@openticker/plugin-sdk";
import { describe, expect, it } from "vitest";
import eplNext from "../../../fixtures/espn-scores/epl-20261212-2026-12-06.json" with {
  type: "json",
};
import eplToday from "../../../fixtures/espn-scores/epl-scoreboard-2026-12-06.json" with {
  type: "json",
};
import mlbLastDay from "../../../fixtures/espn-scores/mlb-20260927-2026-12-06.json" with {
  type: "json",
};
import mlbSeries from "../../../fixtures/espn-scores/mlb-20261028-2026-12-06.json" with {
  type: "json",
};
import mlbToday from "../../../fixtures/espn-scores/mlb-scoreboard-2026-12-06.json" with {
  type: "json",
};
import mlsFinal from "../../../fixtures/espn-scores/mls-20261205-2026-12-06.json" with {
  type: "json",
};
import mlsToday from "../../../fixtures/espn-scores/mls-scoreboard-2026-12-06.json" with {
  type: "json",
};
import nbaFinals from "../../../fixtures/espn-scores/nba-20261123-2026-12-06.json" with {
  type: "json",
};
import nbaToday from "../../../fixtures/espn-scores/nba-scoreboard-2026-12-06.json" with {
  type: "json",
};
import nbaLive from "../../../fixtures/espn-scores/nba-scoreboard-live-2026-12-06.json" with {
  type: "json",
};
import ncaabFinals from "../../../fixtures/espn-scores/ncaab-20261205-2026-12-06.json" with {
  type: "json",
};
import ncaabToday from "../../../fixtures/espn-scores/ncaab-scoreboard-2026-12-06.json" with {
  type: "json",
};
import ncaafRivalry from "../../../fixtures/espn-scores/ncaaf-20261128-2026-12-06.json" with {
  type: "json",
};
import ncaafArmyNavy from "../../../fixtures/espn-scores/ncaaf-20261212-2026-12-06.json" with {
  type: "json",
};
import ncaafToday from "../../../fixtures/espn-scores/ncaaf-scoreboard-2026-12-06.json" with {
  type: "json",
};
import nflFinals from "../../../fixtures/espn-scores/nfl-20261129-2026-12-06.json" with {
  type: "json",
};
import nflToday from "../../../fixtures/espn-scores/nfl-scoreboard-2026-12-06.json" with {
  type: "json",
};
import nhlFinals from "../../../fixtures/espn-scores/nhl-20261201-2026-12-06.json" with {
  type: "json",
};
import nhlToday from "../../../fixtures/espn-scores/nhl-scoreboard-2026-12-06.json" with {
  type: "json",
};
import nhlLive from "../../../fixtures/espn-scores/nhl-scoreboard-live-2026-12-06.json" with {
  type: "json",
};
import type { League } from "./espn";
import { MAX_ABBREVIATION, MAX_DETAIL, MAX_NAME, normalize } from "./normalize";

/** Shortly after the fixtures were recorded. */
const NOW = Date.UTC(2026, 11, 6, 18, 0);

type Game = Extract<TickerItem, { kind: "game" }>;

const NFL: League = { sport: "football", id: "nfl" };
const NCAAF: League = { sport: "football", id: "college-football" };
const NBA: League = { sport: "basketball", id: "nba" };
const NCAAB: League = { sport: "basketball", id: "mens-college-basketball" };
const NHL: League = { sport: "hockey", id: "nhl" };
const MLB: League = { sport: "baseball", id: "mlb" };
const MLS: League = { sport: "soccer", id: "usa.1" };
const EPL: League = { sport: "soccer", id: "eng.1" };

/** Every recorded board, with its league and its label on the board. */
const BOARDS: readonly (readonly [string, unknown, League, string])[] = [
  ["nfl today", nflToday, NFL, "NFL"],
  ["nfl finals", nflFinals, NFL, "NFL"],
  ["ncaaf today", ncaafToday, NCAAF, "NCAAF"],
  ["ncaaf rivalry week", ncaafRivalry, NCAAF, "NCAAF"],
  ["ncaaf army-navy", ncaafArmyNavy, NCAAF, "NCAAF"],
  ["nba today", nbaToday, NBA, "NBA"],
  ["nba finals", nbaFinals, NBA, "NBA"],
  ["nba live", nbaLive, NBA, "NBA"],
  ["ncaab today", ncaabToday, NCAAB, "NCAAB"],
  ["ncaab finals", ncaabFinals, NCAAB, "NCAAB"],
  ["nhl today", nhlToday, NHL, "NHL"],
  ["nhl finals", nhlFinals, NHL, "NHL"],
  ["nhl live", nhlLive, NHL, "NHL"],
  ["mlb today", mlbToday, MLB, "MLB"],
  ["mlb world series", mlbSeries, MLB, "MLB"],
  ["mlb last day", mlbLastDay, MLB, "MLB"],
  ["mls today", mlsToday, MLS, "MLS"],
  ["mls final", mlsFinal, MLS, "MLS"],
  ["epl today", eplToday, EPL, "EPL"],
  ["epl next matchday", eplNext, EPL, "EPL"],
];

const games = (board: unknown, league: League): Game[] =>
  normalize(board, { league, now: NOW }).map((item) => {
    if (item.kind !== "game") throw new Error(`not a game: ${item.kind}`);
    return item;
  });

const game = (board: unknown, league: League, eventId: string): Game => {
  const found = games(board, league).find((g) => g.id === `espn:${league.id}:${eventId}`);
  if (!found) throw new Error(`no game ${eventId}`);
  return found;
};

/** A recorded pre-game event with a line, changed by `edit`: for hostile and broken input. */
// biome-ignore lint/suspicious/noExplicitAny: edits recorded ESPN JSON in place, any field deep.
function edited(edit: (event: Record<string, any>) => void): unknown {
  const board = JSON.parse(JSON.stringify(nflToday));
  board.events = board.events.filter((e: { id: string }) => e.id === "401873103");
  edit(board.events[0]);
  return board;
}

/**
 * One recorded event, put in progress: its status set from `status` (in progress unless a `name`
 * says otherwise), and its situation replaced by `situation` when one is given.
 */
function liveFrom(
  board: unknown,
  eventId: string,
  status: { period: number; name?: string; shortDetail?: string },
  situation?: Record<string, unknown>,
): unknown {
  const copy = JSON.parse(JSON.stringify(board));
  copy.events = copy.events.filter((e: { id: string }) => e.id === eventId);
  const competition = copy.events[0].competitions[0];
  competition.status = {
    ...competition.status,
    period: status.period,
    type: {
      name: status.name ?? "STATUS_IN_PROGRESS",
      state: "in",
      completed: false,
      ...(status.shortDetail
        ? { detail: status.shortDetail, shortDetail: status.shortDetail }
        : {}),
    },
  };
  if (situation) competition.situation = situation;
  return copy;
}

describe("normalize", () => {
  it.each(BOARDS)(
    "turns every game on the %s board into a valid game item",
    (_, board, league, label) => {
      const raw = (board as { events: unknown[] }).events;
      const items = games(board, league);
      expect(items).toHaveLength(raw.length);
      expect(new Set(items.map((g) => g.id)).size).toBe(items.length);
      for (const g of items) {
        expect(g).toMatchObject({
          source: "espn-scores",
          updatedAt: NOW,
          league: label,
          group: label,
        });
        expect(g.id).toMatch(new RegExp(`^espn:${league.id.replace(".", "\\.")}:\\d+$`));
        expect(["pre", "in", "post"]).toContain(g.state);
        expect(new Date(g.startTime).toISOString()).toBe(g.startTime);
        expect(g.url).toMatch(/^https:\/\/www\.espn\.com\//);
        for (const team of [g.home, g.away]) {
          expect(team.id).toMatch(/^\d+$/);
          expect(team.abbreviation).toMatch(/^[A-Z0-9&]{2,6}$/);
          expect(team.name.length).toBeGreaterThan(0);
          if (team.logo !== undefined) expect(team.logo).toMatch(/^https:\/\/a\.espncdn\.com\//);
          if (team.color !== undefined) expect(team.color).toMatch(/^#[0-9a-f]{6}$/);
          if (team.alternateColor !== undefined)
            expect(team.alternateColor).toMatch(/^#[0-9a-f]{6}$/);
          if (g.state === "pre" || g.statusLabel) expect(team.score).toBeUndefined();
          else expect(Number.isInteger(team.score)).toBe(true);
          if (team.rank !== undefined) expect(team.rank).toBeGreaterThanOrEqual(1);
          if (team.rank !== undefined) expect(team.rank).toBeLessThanOrEqual(25);
        }
      }
    },
  );

  it("fills a pre-game matchup the way the card needs it", () => {
    expect(game(nflToday, NFL, "401873103")).toEqual({
      id: "espn:nfl:401873103",
      source: "espn-scores",
      group: "NFL",
      url: "https://www.espn.com/nfl/game/_/gameId/401873103/dolphins-broncos",
      updatedAt: NOW,
      kind: "game",
      league: "NFL",
      state: "pre",
      startTime: "2026-12-06T21:05:00.000Z",
      away: {
        id: "15",
        abbreviation: "MIA",
        name: "Dolphins",
        color: "#008e97",
        alternateColor: "#fc4c02",
        logo: "https://a.espncdn.com/i/teamlogos/nfl/500/scoreboard/mia.png",
        record: "1-10",
      },
      home: {
        id: "7",
        abbreviation: "DEN",
        name: "Broncos",
        color: "#0a2343",
        alternateColor: "#fc4c02",
        logo: "https://a.espncdn.com/i/teamlogos/nfl/500/scoreboard/den.png",
        record: "8-3",
      },
      line: { spread: "DEN -16.5", total: 36.5, provider: "DraftKings" },
      broadcast: "Fox",
    });
  });

  it("names the favorite in the spread, home or away", () => {
    expect(game(nflToday, NFL, "401873104").line).toMatchObject({ spread: "PHI -3.5" });
    expect(game(ncaabToday, NCAAB, "401909791").line).toMatchObject({ spread: "KU -5.5" });
  });

  it("uses the puck line and goal line, never the moneyline, as the spread", () => {
    expect(game(nhlToday, NHL, "401892871").line).toEqual({
      spread: "PIT -1.5",
      total: 6.5,
      provider: "DraftKings",
    });
    expect(game(nhlToday, NHL, "401892874").line).toMatchObject({ spread: "EDM -1.5" });
    expect(game(eplNext, EPL, "401879206").line).toMatchObject({ spread: "BRE -0.5", total: 2.5 });
    expect(game(eplNext, EPL, "401878743").line).toMatchObject({ spread: "LIV -0.5" });
    for (const g of [...games(nhlToday, NHL), ...games(eplNext, EPL), ...games(mlsToday, MLS)]) {
      expect(g.line?.spread ?? "").not.toMatch(/\d{3}/);
    }
  });

  it("gives a live game its score, period and clock", () => {
    expect(game(nflToday, NFL, "401873098")).toMatchObject({
      state: "in",
      period: "Q1",
      clock: "5:20",
      away: { abbreviation: "DET", score: 7 },
      home: { abbreviation: "ATL", score: 2 },
    });
    expect(game(nflToday, NFL, "401873101")).toMatchObject({ period: "Q2", clock: "14:16" });
    const live = game(ncaabToday, NCAAB, "401906776");
    expect(live).toMatchObject({
      state: "in",
      period: "H2",
      clock: "3:33",
      home: { abbreviation: "FLA", score: 78, rank: 3 },
      away: { abbreviation: "UVM", score: 45 },
    });
    expect(live.overtime).toBeUndefined();
    expect(live.away.rank).toBeUndefined();
    expect(game(nbaLive, NBA, "401937096")).toMatchObject({
      state: "in",
      period: "Q2",
      clock: "3:13",
      away: { abbreviation: "PHX", score: 40 },
      home: { abbreviation: "HOU", score: 58 },
    });
    expect(game(nhlLive, NHL, "401892871")).toMatchObject({
      state: "in",
      period: "P2",
      clock: "3:22",
      away: { abbreviation: "SJ", score: 2 },
      home: { abbreviation: "PIT", score: 1 },
    });
  });

  it("gives a live football game its down and distance, field position and the ball", () => {
    // ATL (home, ESPN id 1) has the ball at the DET 48; CIN (away, id 4) at its own 11.
    expect(game(nflToday, NFL, "401873098")).toMatchObject({
      period: "Q1",
      clock: "5:20",
      detail: "2nd & 10",
      subDetail: "at DET 48",
      possession: "home",
    });
    const cin = game(nflToday, NFL, "401873097");
    expect(cin).toMatchObject({ detail: "1st & 10", subDetail: "at CIN 11", possession: "away" });
    expect(cin.redZone).toBeUndefined();
    expect(game(nflToday, NFL, "401873099")).toMatchObject({
      detail: "3rd & 6",
      subDetail: "at GB 38",
      possession: "away",
    });
  });

  it("keeps the ball and the red zone through a timeout, with no down to show", () => {
    // NYG in the red zone during an official timeout: ESPN sends `down: -1` and no text.
    const timeout = game(nflToday, NFL, "401873095");
    expect(timeout).toMatchObject({ possession: "home", redZone: true });
    expect(timeout.detail).toBeUndefined();
    expect(timeout.subDetail).toBeUndefined();
  });

  it("drops the football situation at halftime, when it no longer applies", () => {
    const half = game(
      liveFrom(nflToday, "401873098", { period: 2, name: "STATUS_HALFTIME" }),
      NFL,
      "401873098",
    );
    expect(half.period).toBe("HALF");
    for (const field of ["detail", "subDetail", "possession", "redZone"] as const)
      expect(half[field]).toBeUndefined();
  });

  it("adds nothing ESPN doesn't send to live basketball and hockey: period and clock only", () => {
    for (const g of [
      game(nbaLive, NBA, "401937096"),
      game(nhlLive, NHL, "401892871"),
      game(ncaabToday, NCAAB, "401906776"),
    ]) {
      for (const field of [
        "detail",
        "subDetail",
        "possession",
        "redZone",
        "bases",
        "outs",
      ] as const)
        expect(g[field]).toBeUndefined();
    }
  });

  it("shows the soccer minute, and HALF at halftime", () => {
    const soccer = game(mlsToday, MLS, "401937455");
    expect(soccer).toMatchObject({ state: "in", clock: "66'", home: { score: 1 } });
    expect(soccer.period).toBeUndefined();
    const half = game(
      liveFrom(mlsToday, "401937455", { period: 1, name: "STATUS_HALFTIME", shortDetail: "HT" }),
      MLS,
      "401937455",
    );
    expect(half.period).toBe("HALF");
    expect(half.clock).toBeUndefined();
  });

  // No live MLB board is recorded yet (#237): these edit the real World Series final into an
  // inning in progress, with the situation fields ESPN sends for a live game.
  it("gives a live baseball game its inning and half, count, outs and runners", () => {
    const g = game(
      liveFrom(
        mlbSeries,
        "401908046",
        { period: 5, shortDetail: "Top 5th" },
        { balls: 2, strikes: 1, outs: 1, onFirst: true, onSecond: false, onThird: true },
      ),
      MLB,
      "401908046",
    );
    expect(g).toMatchObject({
      state: "in",
      period: "TOP 5",
      detail: "2-1 count",
      outs: 1,
      bases: [true, false, true],
    });
    // The card draws the outs as lights (#263), so there's no outs line.
    expect(g.subDetail).toBeUndefined();
    expect(g.clock).toBeUndefined();
    expect(g.overtime).toBeUndefined();
  });

  it("gives the live baseball card's situation: MLB_LIVE's fields, no outs line (#263)", () => {
    // `MLB_LIVE` in packages/core/src/testing/games.ts matches `matchup-live-baseball.png` LED for
    // LED (game-card.test.ts); these are its situation fields, from the same inning edited in.
    const g = game(
      liveFrom(
        mlbSeries,
        "401908046",
        { period: 7, shortDetail: "Top 7th" },
        { balls: 2, strikes: 1, outs: 1, onFirst: true, onSecond: false, onThird: true },
      ),
      MLB,
      "401908046",
    );
    const { period, clock, detail, subDetail, outs, bases } = g;
    expect({ period, clock, detail, subDetail, outs, bases }).toEqual({
      period: "TOP 7",
      clock: undefined,
      detail: "2-1 count",
      subDetail: undefined,
      outs: 1,
      bases: [true, false, true],
    });
  });

  it("shows the middle and end of an inning without a count, and extra innings", () => {
    for (const [shortDetail, period] of [
      ["Mid 6th", "MID 6"],
      ["End 6th", "END 6"],
    ] as const) {
      const between = game(
        liveFrom(mlbSeries, "401908046", { period: 6, shortDetail }, { outs: 3 }),
        MLB,
        "401908046",
      );
      expect(between.period).toBe(period);
      for (const field of ["detail", "subDetail", "outs", "bases"] as const)
        expect(between[field]).toBeUndefined();
    }
    const extras = game(
      liveFrom(
        mlbSeries,
        "401908046",
        { period: 10, shortDetail: "Bot 10th" },
        { balls: 0, strikes: 0, outs: 2, onFirst: false, onSecond: false, onThird: false },
      ),
      MLB,
      "401908046",
    );
    expect(extras).toMatchObject({
      period: "BOT 10",
      detail: "0-0 count",
      outs: 2,
      bases: [false, false, false],
      overtime: true,
    });
  });

  it("drops a situation it can't read, and caps its text", () => {
    const g = game(
      liveFrom(
        mlbSeries,
        "401908046",
        { period: 3, shortDetail: "Top 3rd" },
        { balls: 9, strikes: "x", outs: 7, onFirst: "yes", onSecond: false, onThird: false },
      ),
      MLB,
      "401908046",
    );
    expect(g.period).toBe("TOP 3");
    for (const field of ["detail", "subDetail", "outs", "bases"] as const)
      expect(g[field]).toBeUndefined();
    const odd = game(
      liveFrom(mlbSeries, "401908046", { period: 3, shortDetail: "<b>Top</b> 3rd" }, { outs: 1 }),
      MLB,
      "401908046",
    );
    expect(odd.period).toBeUndefined();
    const football = game(
      liveFrom(
        nflToday,
        "401873098",
        { period: 1 },
        {
          down: 1,
          shortDownDistanceText: `<script>${"&".repeat(10_000)}`,
          possessionText: "Z".repeat(10_000),
          possession: "not a team",
          isRedZone: "true",
        },
      ),
      NFL,
      "401873098",
    );
    expect(Array.from(football.detail ?? "").length).toBeLessThanOrEqual(MAX_DETAIL);
    expect(football.detail?.startsWith("<script>")).toBe(true); // plain text, drawn as is
    expect(Array.from(football.subDetail ?? "").length).toBeLessThanOrEqual(MAX_DETAIL);
    expect(football.possession).toBeUndefined();
    expect(football.redZone).toBeUndefined();
  });

  it("marks games that went past regulation, in every sport", () => {
    const overtime = (board: unknown, league: League) =>
      games(board, league)
        .filter((g) => g.overtime === true)
        .map((g) => g.id.split(":")[2]);
    expect(overtime(nflFinals, NFL)).toEqual(["401873085"]);
    expect(overtime(ncaafRivalry, NCAAF).sort()).toEqual(["401856877", "401858541"]);
    expect(overtime(nhlFinals, NHL).sort()).toEqual(["401892836", "401892838", "401892839"]);
    expect(overtime(nbaFinals, NBA)).toHaveLength(1);
    expect(overtime(ncaabFinals, NCAAB)).toHaveLength(1);
    expect(overtime(mlbLastDay, MLB)).toEqual(["401817116"]);
    expect(overtime(eplToday, EPL)).toEqual([]);
    for (const g of games(nflFinals, NFL)) expect(g.state).toBe("post");
  });

  it("notes how a final went past regulation: a shootout, an overtime, extra innings", () => {
    expect(game(nhlFinals, NHL, "401892836").finalNote).toBe("SO");
    expect(game(nhlFinals, NHL, "401892839").finalNote).toBe("SO");
    expect(game(nhlFinals, NHL, "401892838").finalNote).toBe("OT");
    expect(game(mlbLastDay, MLB, "401817116")).toMatchObject({ overtime: true, finalNote: "10" });
    const notes = (board: unknown, league: League) =>
      games(board, league).filter((g) => g.finalNote !== undefined).length;
    expect(notes(nhlFinals, NHL)).toBe(3);
    expect(notes(mlbLastDay, MLB)).toBe(1);
    expect(notes(eplToday, EPL)).toBe(0);
    expect(notes(nflToday, NFL)).toBe(0);
  });

  it("takes only a short note in letters and digits from the final's text", () => {
    const final = (shortDetail: unknown) =>
      normalize(
        edited((e) => {
          e.competitions[0].status.type = { name: "STATUS_FINAL", state: "post", shortDetail };
        }),
        { league: NFL, now: NOW },
      )[0];
    expect(final("Final/2OT")).toMatchObject({ finalNote: "2OT" });
    for (const odd of ["Final", "Final/", "Final/<b>", "Final/OVERTIME", "F/OT", 7, null]) {
      expect(final(odd)).not.toHaveProperty("finalNote");
    }
    const live = edited((e) => {
      e.competitions[0].status.type = {
        name: "STATUS_IN_PROGRESS",
        state: "in",
        shortDetail: "Final/OT",
      };
    });
    expect(normalize(live, { league: NFL, now: NOW })[0]).not.toHaveProperty("finalNote");
  });

  it("labels a canceled game instead of showing it as a 0-0 final", () => {
    const ids = games(mlbLastDay, MLB).map((g) => g.id);
    expect(ids).toHaveLength(15);
    const canceled = game(mlbLastDay, MLB, "401817103");
    expect(canceled).toMatchObject({ state: "post", statusLabel: "CANC" });
    expect(canceled.home.score).toBeUndefined();
    expect(canceled.away.score).toBeUndefined();
    expect(canceled).not.toHaveProperty("overtime");
    expect(canceled).not.toHaveProperty("finalNote");
    for (const g of games(mlbLastDay, MLB))
      if (g.id !== canceled.id) expect(g).not.toHaveProperty("statusLabel");
  });

  it("labels every status that isn't played as scheduled, and keeps ESPN's state", () => {
    const labelled = (name: string, state: string) =>
      normalize(
        edited((e) => {
          e.competitions[0].status.type = { name, state, shortDetail: "Final/OT" };
          e.competitions[0].status.period = 5;
        }),
        { league: NFL, now: NOW },
      )[0] as Game | undefined;
    for (const [name, state, label] of [
      ["STATUS_POSTPONED", "pre", "PPD"],
      ["STATUS_CANCELED", "post", "CANC"],
      ["STATUS_SUSPENDED", "in", "SUSP"],
      ["STATUS_FORFEIT", "post", "FFT"],
      ["STATUS_ABANDONED", "post", "ABD"],
    ] as const) {
      const g = labelled(name, state);
      expect(g).toMatchObject({ state, statusLabel: label });
      expect(g?.home.score).toBeUndefined();
      expect(g).not.toHaveProperty("finalNote");
      expect(g).not.toHaveProperty("overtime");
      expect(g).not.toHaveProperty("period");
    }
    expect(labelled("STATUS_SCHEDULED", "pre")).not.toHaveProperty("statusLabel");
  });

  it("names one short TV network, national first, and skips names too long to show", () => {
    expect(game(nflToday, NFL, "401873103").broadcast).toBe("Fox");
    expect(game(nflToday, NFL, "401873098").broadcast).toBe("CBS");
    expect(game(mlsToday, MLS, "401937600").broadcast).toBe("FS1");
    // National ESPN+ over the away team's MINNHL and the home team's local Prime Video.
    expect(game(nhlFinals, NHL, "401892838").broadcast).toBe("ESPN+");
    expect(game(mlbLastDay, MLB, "401817116").broadcast).toBe("MLB.TV");
    // Local only: `Arizona's Family 3TV` is too long, so the next name.
    expect(game(nbaToday, NBA, "401937096").broadcast).toBe("Suns Live");
    expect(game(nbaToday, NBA, "401937102")).not.toHaveProperty("broadcast");
    const odd = (broadcasts: unknown) =>
      normalize(
        edited((e) => {
          e.competitions[0].broadcasts = broadcasts;
        }),
        { league: NFL, now: NOW },
      )[0];
    for (const broadcasts of [
      [{ market: "national", names: ["A network name far too long"] }],
      [{ market: "national", names: [42, null, ""] }],
      [{ names: "CBS" }],
      "CBS",
      null,
    ]) {
      expect(odd(broadcasts)).not.toHaveProperty("broadcast");
    }
    expect(
      odd([
        { market: "home", names: ["KJZZ"] },
        { market: "national", names: ["TNT"] },
      ]),
    ).toMatchObject({
      broadcast: "TNT",
    });
  });

  it("ranks college teams from the AP poll, and only the top 25", () => {
    const ranked = (board: unknown, league: League) =>
      games(board, league)
        .flatMap((g) => [g.home, g.away])
        .filter((t) => t.rank !== undefined);
    expect(ranked(ncaafRivalry, NCAAF)).toHaveLength(18);
    expect(ranked(ncaabFinals, NCAAB)).toHaveLength(12);
    expect(game(ncaafRivalry, NCAAF, "401858541")).toMatchObject({
      away: { abbreviation: "WASH", rank: 24 },
      home: { abbreviation: "ORE", rank: 12 },
    });
    expect(ranked(nflToday, NFL)).toEqual([]);
  });

  it("takes an unknown league's label from ESPN", () => {
    const board = { ...eplToday, leagues: [{ abbreviation: "La Liga" }] };
    const items = games(board, { sport: "soccer", id: "esp.1" });
    expect(items[0]).toMatchObject({ league: "LA LIGA", group: "LA LIGA" });
    expect(items[0]?.id).toMatch(/^espn:esp\.1:/);
  });

  it("returns nothing, without throwing, for a body that isn't a scoreboard", () => {
    for (const body of [
      null,
      undefined,
      42,
      "<html>",
      [],
      {},
      { events: "x" },
      { events: [null, 1] },
    ]) {
      expect(normalize(body, { league: NFL, now: NOW })).toEqual([]);
    }
  });

  it("drops an event it can't place, and keeps what it can of the rest", () => {
    const noDate = edited((e) => {
      e.date = "soon";
    });
    expect(normalize(noDate, { league: NFL, now: NOW })).toEqual([]);
    const oneTeam = edited((e) => {
      e.competitions[0].competitors.pop();
    });
    expect(normalize(oneTeam, { league: NFL, now: NOW })).toEqual([]);
    const noState = edited((e) => {
      delete e.competitions[0].status;
      delete e.status;
    });
    expect(normalize(noState, { league: NFL, now: NOW })).toEqual([]);
    const bare = edited((e) => {
      for (const c of e.competitions[0].competitors) {
        c.team = { id: c.team.id, abbreviation: c.team.abbreviation };
        delete c.records;
        delete c.curatedRank;
      }
      delete e.competitions[0].odds;
      delete e.links;
    });
    const [g] = games(bare, NFL);
    expect(g?.home).toEqual({
      id: expect.any(String),
      abbreviation: expect.any(String),
      name: g?.home.abbreviation,
    });
    expect(g?.line).toBeUndefined();
    expect(g?.url).toBeUndefined();
  });

  it("caps hostile text and drops links that aren't ESPN's http(s) pages", () => {
    const hostile = edited((e) => {
      const [home, away] = e.competitions[0].competitors;
      home.team.shortDisplayName = `<img src=x onerror=alert(1)>${"A".repeat(10_000)}`;
      home.team.abbreviation = "<script>alert(1)</script>";
      home.team.logo = "javascript:alert(1)";
      home.team.color = "red; background:url(x)";
      home.records = [{ type: "total", summary: "9".repeat(10_000) }];
      away.team.logo = "http://a.espncdn.com/logo.png";
      away.team.alternateColor = "#00ff00";
      e.links = [
        { rel: ["desktop", "event"], href: "javascript:alert(1)" },
        { rel: ["desktop", "event"], href: "https://sportsbook.draftkings.com/event/1" },
      ];
      e.competitions[0].odds[0].provider.name = "X".repeat(5_000);
    });
    const [g] = games(hostile, NFL);
    if (!g) throw new Error("the game was dropped");
    expect(Array.from(g.home.name).length).toBeLessThanOrEqual(MAX_NAME);
    expect(g.home.name.startsWith("<img src=x")).toBe(true); // plain text: the renderer draws it as is
    expect(g.home.abbreviation.length).toBeLessThanOrEqual(MAX_ABBREVIATION);
    expect(g.home.logo).toBeUndefined();
    expect(g.home.color).toBeUndefined();
    expect(g.home.record?.length ?? 0).toBeLessThanOrEqual(12);
    expect(g.away.logo).toBe("http://a.espncdn.com/logo.png");
    expect(g.away.alternateColor).toBeUndefined();
    expect(g.url).toBeUndefined();
    expect(g.line?.provider?.length ?? 0).toBeLessThanOrEqual(24);
    expect(JSON.stringify(g)).not.toMatch(/draftkings\.com|javascript:/i);
  });

  it("never passes on a sportsbook link from ESPN's odds", () => {
    for (const [, board, league] of BOARDS) {
      expect(JSON.stringify(normalize(board, { league, now: NOW }))).not.toMatch(
        /sportsbook\.|draftkings\.com|wpcid/i,
      );
    }
  });
});
