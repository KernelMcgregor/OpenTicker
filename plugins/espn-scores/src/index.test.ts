import { HttpError } from "@openticker/plugin-sdk";
import { fakeContext } from "@openticker/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import nfl from "../../../fixtures/espn-scores/nfl-scoreboard-2026-12-06.json" with {
  type: "json",
};
import nhl from "../../../fixtures/espn-scores/nhl-scoreboard-2026-12-06.json" with {
  type: "json",
};
import manifest from "../plugin.json" with { type: "json" };
import { scoreboardUrl } from "./espn";
import scores, { type ScoresConfig } from "./index";

const NOW = Date.UTC(2026, 11, 6, 18, 0);
const NFL = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard";
const NHL = "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard";
const both: ScoresConfig = {
  leagues: [
    { sport: "football", id: "nfl" },
    { sport: "hockey", id: "nhl" },
  ],
};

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
    await expect(
      scores.fetch(ctx, manifest.configSchema.default as ScoresConfig),
    ).rejects.toThrow();
    expect(ctx.requests.map((r) => r.url)).toEqual([
      `${NFL}`,
      "https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard",
      "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
      "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard",
      NHL,
      "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard",
    ]);
    for (const request of ctx.requests) {
      expect(request.as).toBe("json");
      expect(manifest.hosts).toContain(/^https:\/\/([^/?#]+)/.exec(request.url)?.[1]);
    }
  });

  it("returns every configured league's games, in config order", async () => {
    const ctx = fakeContext({ responses: { [NFL]: nfl, [NHL]: nhl }, now: NOW });
    const { items, nextRefreshMs } = await scores.fetch(ctx, both);
    expect(items).toHaveLength(nfl.events.length + nhl.events.length);
    expect(items[0]).toMatchObject({ kind: "game", league: "NFL", updatedAt: NOW });
    expect(items.at(-1)).toMatchObject({ kind: "game", league: "NHL" });
    // Adaptive refresh is #46: until then the core uses plugin.json's refreshMs.
    expect(nextRefreshMs).toBeUndefined();
  });

  it("still shows the other leagues when one fails, with a warning", async () => {
    const ctx = fakeContext({
      responses: { [NFL]: new HttpError("status", "HTTP 503", 503), [NHL]: nhl },
      now: NOW,
    });
    const { items } = await scores.fetch(ctx, both);
    expect(items).toHaveLength(nhl.events.length);
    expect(ctx.warnings).toEqual(["nfl: status"]);
  });

  it("fails when every league fails, so the core backs off and keeps the last games", async () => {
    const limited = new HttpError("rate-limited", "HTTP 429", 429, 30_000);
    const ctx = fakeContext({ responses: { [NFL]: limited, [NHL]: limited }, now: NOW });
    await expect(scores.fetch(ctx, both)).rejects.toBe(limited);
  });

  it("fails the whole refresh when ESPN rate-limits any league, so the core backs off", async () => {
    const limited = new HttpError("rate-limited", "HTTP 429", 429, 30_000);
    const ctx = fakeContext({ responses: { [NFL]: nfl, [NHL]: limited }, now: NOW });
    await expect(scores.fetch(ctx, both)).rejects.toBe(limited);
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
    } as unknown as ScoresConfig;
    const { items } = await scores.fetch(ctx, config);
    expect(ctx.requests.map((r) => r.url)).toEqual([NHL]);
    expect(items).toHaveLength(nhl.events.length);

    for (const empty of [{ leagues: [] }, {}, null] as unknown as ScoresConfig[]) {
      const idle = fakeContext({ now: NOW });
      expect(await scores.fetch(idle, empty)).toEqual({ items: [] });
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
