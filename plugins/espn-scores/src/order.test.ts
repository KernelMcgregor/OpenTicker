import { fakeContext } from "@openticker/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import nfl from "../../../fixtures/espn-scores/nfl-scoreboard-2026-12-06.json" with {
  type: "json",
};
import nhl from "../../../fixtures/espn-scores/nhl-scoreboard-2026-12-06.json" with {
  type: "json",
};
import scores from "./index";
import { normalize } from "./normalize";
import { channelOrder, MAX_MY_TEAMS, myTeams } from "./order";

const NOW = Date.UTC(2026, 11, 6, 18, 30);
const NFL = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard";
const NHL = "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard";
const league = { sport: "football", id: "nfl" } as const;
/** A game's teams and state, to read an order at a glance. */
const show = (item: { kind: string } & Record<string, unknown>) =>
  item.kind === "game"
    ? `${(item.away as { abbreviation: string }).abbreviation}@${(item.home as { abbreviation: string }).abbreviation} ${item.state}`
    : item.kind;

describe("myTeams", () => {
  it("reads abbreviations, upper-cased, and drops anything else", () => {
    expect([...myTeams(["nyg", "NYR", " x ", 7, "", "TOOLONGX", null])]).toEqual(["NYG", "NYR"]);
    expect(myTeams(undefined).size).toBe(0);
    expect(myTeams("nyg").size).toBe(0);
    expect(myTeams(Array.from({ length: 80 }, (_, i) => `T${i}`)).size).toBe(MAX_MY_TEAMS);
  });

  it("reads a team scoped to its league as `league:abbr` (#265)", () => {
    expect([...myTeams(["NFL:mia", "college-football:mia", "eng.1:ars", "nyr"])]).toEqual([
      "nfl:MIA",
      "college-football:MIA",
      "eng.1:ARS",
      "NYR",
    ]);
    // A league that isn't an ESPN league id, or an empty part: dropped.
    expect(
      myTeams([
        "nfl:",
        ":mia",
        "n f l:mia",
        "nfl:mia:x",
        "nfl-:mia",
        "nfl:TOOLONGX",
        `${"a".repeat(41)}:mia`,
      ]).size,
    ).toBe(0);
  });
});

describe("channelOrder (#236)", () => {
  const games = normalize(nfl, { league, now: NOW });

  it("plays live games first, then the rest by start time, ESPN's order breaking ties", () => {
    expect(channelOrder(games, new Set(), "nfl").map(show)).toEqual([
      "DET@ATL in",
      "JAX@CHI in",
      "CIN@CLE in",
      "WSH@TEN in",
      "GB@NO in",
      "SF@NYG in",
      "LAC@TB in",
      // Thursday's final started before today's games.
      "KC@LAR post",
      "MIA@DEN pre",
      "PHI@ARI pre",
      "CAR@MIN pre",
      "BUF@NE pre",
      "HOU@PIT pre",
      "DAL@SEA pre",
    ]);
  });

  it("puts a followed team's games first, home or away, live before upcoming", () => {
    const order = channelOrder(games, myTeams(["buf", "sf", "kc"]), "nfl").map(show);
    expect(order.slice(0, 4)).toEqual(["SF@NYG in", "KC@LAR post", "BUF@NE pre", "DET@ATL in"]);
    expect(order).toHaveLength(games.length);
  });

  it("never counts a postponed game as live", () => {
    const [first, second] = games;
    if (first?.kind !== "game" || second?.kind !== "game") throw new Error("no games");
    const ppd = { ...first, statusLabel: "PPD" };
    expect(channelOrder([ppd, second], new Set(), "nfl").map((g) => g.id)).toEqual([
      second.id,
      first.id,
    ]);
  });
});

describe("espn-scores plugin: channels", () => {
  it("sends each league's games together, in config order, followed teams first", async () => {
    const ctx = fakeContext({ responses: { [NFL]: nfl, [NHL]: nhl }, now: NOW });
    const { items } = await scores.fetch(ctx, {
      leagues: [
        { sport: "hockey", id: "nhl" },
        { sport: "football", id: "nfl" },
      ],
      myTeams: ["buf"],
    });
    const groups = items.map((item) => item.group);
    expect([...new Set(groups)]).toEqual(["NHL", "NFL"]);
    // One run per league, so each is one channel.
    expect(groups.lastIndexOf("NHL")).toBeLessThan(groups.indexOf("NFL"));
    const nhlGames = items.filter((i) => i.group === "NHL");
    const nflGames = items.filter((i) => i.group === "NFL");
    expect(show(nhlGames[0] as never)).toBe("BUF@SEA pre");
    expect(show(nflGames[0] as never)).toBe("BUF@NE pre");
  });

  it("follows a scoped team in its league only, and a bare one in every league (#265)", async () => {
    const ctx = fakeContext({ responses: { [NFL]: nfl, [NHL]: nhl }, now: NOW });
    const first = async (myTeams: string[]) => {
      const { items } = await scores.fetch(ctx, {
        leagues: [
          { sport: "hockey", id: "nhl" },
          { sport: "football", id: "nfl" },
        ],
        myTeams,
      });
      const lead = (group: string) => show(items.find((i) => i.group === group) as never);
      return { nhl: lead("NHL"), nfl: lead("NFL") };
    };
    const unfollowed = await first([]);
    // The Bills, not the Sabres.
    expect(await first(["nfl:buf"])).toEqual({ nhl: unfollowed.nhl, nfl: "BUF@NE pre" });
    // The Sabres, not the Bills.
    expect(await first(["NHL:BUF"])).toEqual({ nhl: "BUF@SEA pre", nfl: unfollowed.nfl });
    // Bare: both.
    expect(await first(["buf"])).toEqual({ nhl: "BUF@SEA pre", nfl: "BUF@NE pre" });
  });
});
