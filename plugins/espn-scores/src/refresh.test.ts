import type { TickerItem } from "@openticker/plugin-sdk";
import { describe, expect, it } from "vitest";
import eplNext from "../../../fixtures/espn-scores/epl-20261212-2026-12-06.json" with {
  type: "json",
};
import eplToday from "../../../fixtures/espn-scores/epl-scoreboard-2026-12-06.json" with {
  type: "json",
};
import mlbToday from "../../../fixtures/espn-scores/mlb-scoreboard-2026-12-06.json" with {
  type: "json",
};
import ncaafToday from "../../../fixtures/espn-scores/ncaaf-scoreboard-2026-12-06.json" with {
  type: "json",
};
import nflToday from "../../../fixtures/espn-scores/nfl-scoreboard-2026-12-06.json" with {
  type: "json",
};
import nhlToday from "../../../fixtures/espn-scores/nhl-scoreboard-2026-12-06.json" with {
  type: "json",
};
import manifest from "../plugin.json" with { type: "json" };
import type { League } from "./espn";
import { normalize } from "./normalize";
import { GAME_DAY_MS, IDLE_MS, LIVE_MS, nextRefreshMs } from "./refresh";

const NEW_YORK = "America/New_York";
const MIN = 60_000;
const at = (iso: string) => Date.parse(iso);

/** The board's games as the plugin returns them. */
function games(board: unknown, sport: League["sport"], id: string): TickerItem[] {
  return normalize(board, { league: { sport, id }, now: at("2026-12-06T18:00Z") });
}

const nfl = games(nflToday, "football", "nfl");
// First puck drop 20:00Z (3 pm in New York), the last at 01:00Z; every game still `pre`.
const nhl = games(nhlToday, "hockey", "nhl");
// Off-season: the board's next games are spring training, in February.
const mlb = games(mlbToday, "baseball", "mlb");
// Every game final, all of them this morning in New York.
const eplFinals = games(eplToday, "soccer", "eng.1");
const eplNextWeek = games(eplNext, "soccer", "eng.1");
// Finals, the last at 01:00Z on Dec 6: Saturday evening in New York, Sunday in UTC.
const ncaaf = games(ncaafToday, "football", "college-football");

describe("nextRefreshMs", () => {
  it("is 15 s while any game is live", () => {
    expect(nfl.some((g) => g.kind === "game" && g.state === "in")).toBe(true);
    expect(nextRefreshMs(nfl, at("2026-12-06T18:30Z"), NEW_YORK)).toBe(LIVE_MS);
    // One live league is enough, whatever the others are doing.
    expect(nextRefreshMs([...mlb, ...nhl, ...nfl], at("2026-12-06T18:30Z"), NEW_YORK)).toBe(
      LIVE_MS,
    );
  });

  it("is 2 min on a game day with nothing live", () => {
    expect(nextRefreshMs(nhl, at("2026-12-06T18:00Z"), NEW_YORK)).toBe(GAME_DAY_MS);
  });

  it("speeds up 10 min before the first start, and wakes up in time for it", () => {
    // 19:49: the 10-minute window opens at 19:50, so the next refresh is then, not at 19:51.
    expect(nextRefreshMs(nhl, at("2026-12-06T19:49Z"), NEW_YORK)).toBe(MIN);
    expect(nextRefreshMs(nhl, at("2026-12-06T19:50Z"), NEW_YORK)).toBe(LIVE_MS);
    expect(nextRefreshMs(nhl, at("2026-12-06T19:59Z"), NEW_YORK)).toBe(LIVE_MS);
  });

  it("stays at 15 s through a late start, but not for a game stuck before its start", () => {
    // 30 min past the start and still `pre`: a delay, so the first score is due any moment.
    expect(nextRefreshMs(nhl, at("2026-12-06T20:30Z"), NEW_YORK)).toBe(LIVE_MS);
    // 70 min past it: back to the game-day pace until 21:50, 10 min before the next game.
    expect(nextRefreshMs(nhl, at("2026-12-06T21:10Z"), NEW_YORK)).toBe(GAME_DAY_MS);
  });

  it("is 30 min once every game today is final (#249, ADR 0034)", () => {
    expect(nextRefreshMs(eplFinals, at("2026-12-06T18:00Z"), NEW_YORK)).toBe(IDLE_MS);
    // A final beside a game still to start today keeps the game-day pace.
    expect(nextRefreshMs([...eplFinals, ...nhl], at("2026-12-06T18:00Z"), NEW_YORK)).toBe(
      GAME_DAY_MS,
    );
  });

  it("is 30 min with no games today", () => {
    expect(nextRefreshMs(mlb, at("2026-12-06T18:00Z"), NEW_YORK)).toBe(IDLE_MS);
    expect(nextRefreshMs(eplNextWeek, at("2026-12-06T18:00Z"), NEW_YORK)).toBe(IDLE_MS);
    expect(nextRefreshMs([], at("2026-12-06T18:00Z"), NEW_YORK)).toBe(IDLE_MS);
  });

  it("counts today in the local time zone", () => {
    // The last puck drop, 01:00Z, is this evening in New York and tomorrow in UTC.
    const last = nhl.filter((g) => g.kind === "game" && g.startTime.startsWith("2026-12-07T01"));
    expect(last).not.toHaveLength(0);
    expect(nextRefreshMs(last, at("2026-12-06T18:00Z"), NEW_YORK)).toBe(GAME_DAY_MS);
    expect(nextRefreshMs(last, at("2026-12-06T18:00Z"), "UTC")).toBe(IDLE_MS);
  });

  it("wakes from idle in time for a game just after midnight", () => {
    const [first] = nhl;
    const late = { ...first, startTime: "2026-12-07T05:15:00Z" } as TickerItem; // 00:15 tomorrow
    // 23:50 in New York: the window opens at 00:05, 15 min away.
    expect(nextRefreshMs([late], at("2026-12-07T04:50Z"), NEW_YORK)).toBe(15 * MIN);
  });

  it("ignores items that aren't games and start times that don't parse", () => {
    const [first] = nhl;
    const odd = { ...first, startTime: "tonight" } as TickerItem;
    const headline = { kind: "headline", id: "h", source: "s", title: "t" } as TickerItem;
    expect(nextRefreshMs([odd, headline], at("2026-12-06T19:55Z"), NEW_YORK)).toBe(IDLE_MS);
  });

  it("ignores games not played as scheduled: postponed, suspended, canceled", () => {
    const [first] = nhl;
    const off = (statusLabel: string, state: "pre" | "in" | "post") =>
      ({ ...first, state, statusLabel }) as TickerItem;
    // 5 min before the postponed game's old start: not live, and not a game day.
    expect(nextRefreshMs([off("PPD", "pre")], at("2026-12-06T19:55Z"), NEW_YORK)).toBe(IDLE_MS);
    expect(nextRefreshMs([off("SUSP", "in")], at("2026-12-06T19:55Z"), NEW_YORK)).toBe(IDLE_MS);
    expect(nextRefreshMs([off("CANC", "post")], at("2026-12-06T18:00Z"), NEW_YORK)).toBe(IDLE_MS);
    // The rest of the board still sets the pace.
    expect(nextRefreshMs([off("SUSP", "in"), ...nhl], at("2026-12-06T19:55Z"), NEW_YORK)).toBe(
      LIVE_MS,
    );
  });

  it("never goes below plugin.json's minimum or above 30 min", () => {
    const boards = [nfl, nhl, mlb, eplFinals, eplNextWeek, ncaaf];
    for (let minute = 0; minute < 24 * 60; minute += 23) {
      const now = at("2026-12-06T05:00Z") + minute * MIN;
      for (const board of boards) {
        for (const zone of [NEW_YORK, "UTC", "Asia/Tokyo"]) {
          const ms = nextRefreshMs(board, now, zone);
          expect(ms).toBeGreaterThanOrEqual(manifest.minRefreshMs);
          expect(ms).toBeGreaterThanOrEqual(LIVE_MS);
          expect(ms).toBeLessThanOrEqual(IDLE_MS);
        }
      }
    }
  });
});
