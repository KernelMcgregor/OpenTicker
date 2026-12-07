import { describe, expect, it } from "vitest";
import collegeFinalRef from "../../../../docs/design-refs/cards/matchup-college-final.png?inline";
import finalRef from "../../../../docs/design-refs/cards/matchup-final.png?inline";
import baseballRef from "../../../../docs/design-refs/cards/matchup-live-baseball.png?inline";
import basketballRef from "../../../../docs/design-refs/cards/matchup-live-basketball.png?inline";
import footballRef from "../../../../docs/design-refs/cards/matchup-live-football.png?inline";
import hockeyRef from "../../../../docs/design-refs/cards/matchup-live-hockey.png?inline";
import preGameRef from "../../../../docs/design-refs/cards/matchup-pre-game.png?inline";
import inlineFinalRef from "../../../../docs/design-refs/cards/one-line-matchup-16-row-bands.png?inline";
import inlineLiveRef from "../../../../docs/design-refs/cards/one-line-matchup-live.png?inline";
import { Framebuffer, type Rgb } from "../led/framebuffer";
import type { LedImage } from "../led/image";
import { COLORS } from "../led/palette";
import { BASES } from "../led/sprites";
import { drawType, measureType, type Type } from "../led/type";
import {
  BARE_PRE,
  type GameItem,
  MLB_CANCELED,
  MLB_EXTRAS,
  MLB_LIVE,
  MLB_LOADED,
  NBA_FINAL,
  NBA_LIVE,
  NCAAF_FINAL,
  NFL_FINAL,
  NFL_LIVE,
  NFL_POSTPONED,
  NFL_PRE,
  NFL_RED_ZONE,
  NHL_LIVE,
  NHL_SHOOTOUT,
  SAMPLE_TIME_ZONE,
} from "../testing/games";
import { decodePng, mismatches } from "../testing/png";
import { LADDER as ladder, SAMPLE_NOW } from "../testing/specimens";
import {
  type CardContext,
  gameCard,
  layoutCard,
  situationColors,
  teamSpreads,
  teamWinChances,
} from "./cards";

const ctx = (rows: 16 | 32, more: Partial<CardContext> = {}): CardContext => ({
  rows,
  ladder,
  now: SAMPLE_NOW,
  width: 256,
  timeZone: SAMPLE_TIME_ZONE,
  ...more,
});

/** `game` drawn alone on a board `cols` wide (the reference's width), at the left edge. */
function drawn(game: GameItem, rows: 16 | 32, cols?: number, more: Partial<CardContext> = {}) {
  const card = gameCard(game, ctx(rows, more));
  const fb = new Framebuffer(cols ?? card.width, rows);
  card.draw(fb, 0);
  return { card, fb };
}

describe("teamSpreads", () => {
  it("gives the favorite its own number and the other team the opposite", () => {
    expect(teamSpreads(NFL_PRE)).toEqual({ away: "+2.5", home: "-2.5" });
    const away = { ...NFL_PRE, line: { spread: "KC -14" } };
    expect(teamSpreads(away)).toEqual({ away: "-14", home: "+14" });
    const plus = { ...NFL_PRE, line: { spread: "buf +3" } };
    expect(teamSpreads(plus)).toEqual({ away: "-3", home: "+3" });
  });

  it("is empty when the line names neither team, isn't a number, or is missing", () => {
    const none = { away: "", home: "" };
    for (const spread of ["NYJ -2.5", "EVEN", "BUF", "BUF -2.5 -3", "", "BUF NaN"]) {
      expect(teamSpreads({ ...NFL_PRE, line: { spread } })).toEqual(none);
    }
    expect(teamSpreads({ ...NFL_PRE, line: {} })).toEqual(none);
    const { line: _, ...noLine } = NFL_PRE;
    expect(teamSpreads(noLine)).toEqual(none);
  });
});

describe("teamWinChances", () => {
  it("shows each side's chance as a whole percent; nothing out of range", () => {
    expect(teamWinChances(NFL_PRE)).toEqual({ away: "43%", home: "57%" });
    const odd = { winProb: { away: 1.5, home: Number.NaN, source: "kalshi" as const } };
    expect(teamWinChances(odd)).toEqual({ away: "", home: "" });
    expect(teamWinChances({})).toEqual({ away: "", home: "" });
  });
});

// The design pixel references (docs/design-refs/cards/, one pixel per LED), drawn from hand-built
// items at their own width. Skipped: the logo boxes (placeholder discs stand in for the mockup's),
// and what the item model doesn't carry until #43: the situation's second line on live cards
// (row 24).
describe("matches the matchup pictures, LED for LED", () => {
  const logos32: [number, number, number, number] = [3, 1, 14, 30];
  const cases: [string, string, GameItem, number, 16 | 32, [number, number, number, number][]][] = [
    ["pre-game", preGameRef, NFL_PRE, 133, 32, [logos32]],
    ["live football", footballRef, NFL_LIVE, 95, 32, [logos32, [42, 24, 52, 7]]],
    ["live basketball", basketballRef, NBA_LIVE, 130, 32, [logos32, [42, 24, 87, 7]]],
    ["live hockey", hockeyRef, NHL_LIVE, 110, 32, [logos32, [36, 24, 73, 7]]],
    ["final, overtime", finalRef, NFL_FINAL, 74, 32, [logos32]],
    ["college final", collegeFinalRef, NCAAF_FINAL, 81, 32, [logos32]],
    [
      "one-line final",
      inlineFinalRef,
      NFL_FINAL,
      101,
      16,
      [
        [3, 1, 14, 14],
        [62, 1, 14, 14],
      ],
    ],
    [
      "one-line live",
      inlineLiveRef,
      NBA_LIVE,
      121,
      16,
      [
        [3, 1, 14, 14],
        [66, 1, 14, 14],
      ],
    ],
  ];

  it.each(cases)("%s", async (_, ref, game, cols, rows, skip) => {
    const { card, fb } = drawn(game, rows, cols);
    expect(card.width).toBe(cols);
    expect(mismatches(fb, await decodePng(ref), skip)).toEqual([]);
  });
});

/** Whether `s` in `type` is drawn at (`x`, `y`) on `fb`, and nothing else in its columns. */
function drawsAt(fb: Framebuffer, x: number, y: number, s: string, type: Type, color: Rgb) {
  const want = new Framebuffer(fb.cols, fb.rows);
  drawType(want, x, y, s, type, color);
  const w = measureType(s, type);
  const off: string[] = [];
  for (let yy = 1; yy < fb.rows - 1; yy++)
    for (let xx = x; xx < x + w; xx++)
      if (String(fb.get(xx, yy)) !== String(want.get(xx, yy))) off.push(`${xx},${yy}`);
  return off;
}

describe("final notes and games not played as scheduled", () => {
  it("shows how a final went past regulation: F/SO, F/10", () => {
    for (const [game, label] of [
      [NHL_SHOOTOUT, "F/SO"],
      [MLB_EXTRAS, "F/10"],
    ] as const) {
      const { card, fb } = drawn(game, 32);
      const at = 21 + measureType("2", ladder.big) + 9;
      expect(drawsAt(fb, at, 11, label, ladder.title, COLORS.text)).toEqual([]);
      expect(card.width).toBe(at + measureType(label, ladder.title) + 4);
      const inline = drawn(game, 16);
      const { finalNote: _, ...noNote } = game;
      expect(inline.card.width).toBe(
        drawn(noNote, 16).card.width -
          measureType("F/OT", ladder.body) +
          measureType(label, ladder.body),
      );
    }
  });

  it("caps the note, and keeps F/OT or FINAL without one", () => {
    const note = (finalNote: string) =>
      gameCard({ ...NHL_SHOOTOUT, finalNote }, ctx(32)).width -
      gameCard({ ...NHL_SHOOTOUT, finalNote: "SO" }, ctx(32)).width;
    expect(note("x".repeat(500))).toBe(
      measureType("F/XXXX", ladder.title) - measureType("F/SO", ladder.title),
    );
    const { finalNote: _, ...overtime } = NHL_SHOOTOUT;
    const { fb } = drawn(overtime, 32);
    expect(
      drawsAt(fb, 21 + measureType("2", ladder.big) + 9, 11, "F/OT", ladder.title, COLORS.text),
    ).toEqual([]);
  });

  it("draws a canceled game's label, muted, where the score goes, and no score", () => {
    const { card, fb } = drawn(MLB_CANCELED, 32);
    expect(drawsAt(fb, 21, 11, "CANC", ladder.title, COLORS.muted)).toEqual([]);
    expect(card.width).toBe(21 + measureType("CANC", ladder.title) + 4);
    const inline = drawn(MLB_CANCELED, 16);
    // Away logo, `@`, home logo, then the label in place of the start time.
    const at = 3 + 14 + 3 + measureType("@", ladder.body) + 3 + 14 + 3;
    expect(drawsAt(inline.fb, at, 3, "CANC", ladder.title, COLORS.muted)).toEqual([]);
    expect(inline.card.width).toBe(at + measureType("CANC", ladder.title) + 4);
  });

  it("draws a postponed game's label in place of its start time, records and line", () => {
    const { card, fb } = drawn(NFL_POSTPONED, 32);
    expect(drawsAt(fb, 21, 11, "PPD", ladder.title, COLORS.muted)).toEqual([]);
    expect(card.width).toBe(21 + measureType("PPD", ladder.title) + 4);
  });

  it("caps an untrusted label", () => {
    const { card } = drawn({ ...MLB_CANCELED, statusLabel: "Y".repeat(500) }, 32);
    expect(card.width).toBe(21 + measureType("YYYYY", ladder.title) + 4);
  });

  it("caps an untrusted network name after the day", () => {
    const wide = (broadcast: string) => gameCard({ ...NFL_PRE, broadcast }, ctx(32)).width;
    expect(wide("Z".repeat(500))).toBe(wide("Z".repeat(12)));
    expect(wide("Z".repeat(500))).toBeLessThan(200);
  });
});

describe("game card", () => {
  it("is laid out by kind: layoutCard gives the game card on both boards", () => {
    for (const rows of [16, 32] as const) {
      expect(layoutCard(NFL_LIVE, ctx(rows))?.width).toBe(gameCard(NFL_LIVE, ctx(rows)).width);
    }
  });

  it("frames the whole matchup, full board height", () => {
    for (const rows of [16, 32] as const) {
      const { card, fb } = drawn(NFL_FINAL, rows);
      const frame = [0x2c, 0x2c, 0x36];
      for (const [x, y] of [
        [0, 0],
        [card.width - 1, 0],
        [0, rows - 1],
        [card.width - 1, rows - 1],
      ] as const) {
        expect(fb.get(x, y)).toEqual(frame);
      }
    }
  });

  it("right-aligns three-digit scores and mutes the loser, top or bottom", () => {
    const { fb } = drawn(NBA_FINAL, 32);
    const sw = measureType("104", ladder.big);
    const lit = (y0: number) => {
      const colors = new Set<string>();
      for (let y = y0; y < y0 + 14; y++)
        for (let x = 21; x < 21 + sw; x++) if (fb.isLit(x, y)) colors.add(String(fb.get(x, y)));
      return [...colors];
    };
    expect(lit(1)).toEqual([String(COLORS.muted)]); // NYK lost
    expect(lit(17)).toEqual([String(COLORS.text)]); // MIA won
    // Only the winner gets the arrow, 2 LEDs after the scores.
    const arrow = (y: number) => fb.isLit(21 + sw + 2, y);
    expect(arrow(17 + 4)).toBe(true);
    expect(arrow(1 + 4)).toBe(false);
  });

  it("marks no winner when the scores are level or one is missing", () => {
    const level = { ...NFL_FINAL, home: { ...NFL_FINAL.home, score: 27 } };
    const { score: _, ...unscored } = NFL_FINAL.home;
    const missing = { ...NFL_FINAL, home: unscored };
    for (const game of [level, missing]) {
      const { fb } = drawn(game, 32);
      const sw = measureType("27", ladder.big);
      for (const y of [5, 21]) expect(fb.isLit(21 + sw + 2, y)).toBe(false);
    }
  });

  it("closes up empty columns and invents nothing for a bare item", () => {
    const { card, fb } = drawn(BARE_PRE, 32);
    // Logos and the frame only: no record, spread, win chance, time, day or total.
    expect(card.width).toBe(3 + 14 + 4 + 4);
    for (let y = 1; y < 31; y++)
      for (let x = 18; x < card.width - 1; x++) expect(fb.isLit(x, y)).toBe(false);
    const inline = drawn(BARE_PRE, 16);
    expect(inline.card.width).toBeGreaterThan(0);
  });

  it("caps untrusted text before measuring it", () => {
    const long = { ...NFL_LIVE, detail: "X".repeat(500), period: "Q".repeat(500) };
    expect(gameCard(long, ctx(32)).width).toBeLessThan(400);
    const total = (t: number) => gameCard({ ...NFL_PRE, line: { total: t } }, ctx(32)).width;
    expect(total(48.4999999)).toBe(total(48.5));
    const longScore = { ...NFL_LIVE, away: { ...NFL_LIVE.away, score: 1e20 } };
    expect(gameCard(longScore, ctx(32)).width).toBeLessThan(120);
  });

  it("draws the logo from the lookup when it's ready, and the placeholder until then", () => {
    const red: LedImage = {
      width: 10,
      height: 10,
      data: new Uint8ClampedArray(10 * 10 * 4).map((_, i) =>
        i % 4 === 0 || i % 4 === 3 ? 255 : 0,
      ),
      mask: new Uint8Array(100).fill(1),
    };
    const asked: unknown[][] = [];
    const withLogo = (team: GameItem["home"]) => ({
      ...team,
      logo: `https://x.test/${team.id}.png`,
    });
    const game = { ...NFL_LIVE, away: withLogo(NFL_LIVE.away), home: withLogo(NFL_LIVE.home) };
    const { fb } = drawn(game, 32, undefined, {
      logo: (...args) => {
        asked.push(args);
        return args[1].endsWith("kc.png") ? red : null;
      },
    });
    expect(asked.map(([source, url, size]) => [source, url, size])).toEqual([
      ["sample", "https://x.test/kc.png", 14],
      ["sample", "https://x.test/buf.png", 14],
    ]);
    // The outline is the team's alternate color.
    expect(asked[0]?.[3]).toEqual([0xff, 0xb8, 0x1c]);
    // KC's logo, centered in its box (3, 1, 14 x 14): 10 x 10 from (5, 3).
    expect(fb.get(5, 3)).toEqual([255, 0, 0]);
    expect(fb.isLit(4, 3)).toBe(false);
    // BUF's isn't ready: its placeholder disc in the team's color.
    expect(fb.isLit(10, 24)).toBe(true);
  });

  it("shows start times in the zone it's given", () => {
    const at = (timeZone: string) => {
      const { fb } = drawn(NFL_PRE, 32, undefined, { timeZone });
      return fb;
    };
    const eastern = at("America/New_York");
    const pacific = at("America/Los_Angeles");
    expect(eastern.data).not.toEqual(pacific.data);
  });
});

describe("baseball: bases and outs (#240)", () => {
  const FRAME = [0x2c, 0x2c, 0x36];
  const LOGO = 14;
  /** Where the live column starts: after the logos and the one-digit scores. */
  const COLUMN = 3 + LOGO + 4 + measureType("4", ladder.big) + 9;
  const status32 = (game: GameItem) =>
    measureType([game.period, game.clock].filter(Boolean).join(" ").toUpperCase(), ladder.body);

  /** The 32-row card's bases (first, second, third: taken?) and lit out lights. */
  function read32(game: GameItem) {
    const { fb } = drawn(game, 32);
    const bx = COLUMN + 5 + status32(game) + 4;
    // Each base's center LED, and its top: filled only when taken.
    const centers = [
      [bx + 8 + 2, 1 + 3 + 2],
      [bx + 4 + 2, 1 + 0 + 2],
      [bx + 0 + 2, 1 + 3 + 2],
    ] as const;
    const bases = centers.map(([x, y]) => {
      expect(fb.get(x, y - 2), "a base's top point").toEqual(
        fb.isLit(x, y) ? [...COLORS.secondary] : [...COLORS.muted],
      );
      return fb.isLit(x, y);
    });
    const ox = bx + 13 + 3;
    const outs = [0, 1, 2].map((i) => {
      const c = fb.get(ox + i * 4, 3);
      expect([[...COLORS.text], FRAME]).toContainEqual(c);
      return String(c) === String(COLORS.text);
    });
    return { bases, outs, fb };
  }

  it("draws the bases taken and empty, and one light per out, beside the inning", () => {
    expect(read32(MLB_LIVE)).toMatchObject({
      bases: [true, false, true],
      outs: [true, false, false],
    });
    expect(read32(MLB_LOADED)).toMatchObject({
      bases: [true, true, true],
      outs: [true, true, false],
    });
    const empty = {
      ...MLB_LIVE,
      bases: [false, false, false] as [boolean, boolean, boolean],
      outs: 0,
    };
    expect(read32(empty)).toMatchObject({
      bases: [false, false, false],
      outs: [false, false, false],
    });
    expect(read32({ ...MLB_LIVE, outs: 3 }).outs).toEqual([true, true, true]);
    // Out of range or not a number: clamped, never more than three lights.
    expect(read32({ ...MLB_LIVE, outs: 7 }).outs).toEqual([true, true, true]);
    expect(read32({ ...MLB_LIVE, outs: -2 }).outs).toEqual([false, false, false]);
  });

  it("draws the same 5x5 bases on the 16-row board, top with the status, lights beside (#256)", () => {
    for (const [game, taken, outs] of [
      [MLB_LIVE, 2, 1],
      [MLB_LOADED, 3, 2],
    ] as const) {
      const { bases: _, outs: __, ...bare } = game;
      const { fb } = drawn(game, 16);
      const { fb: without } = drawn(bare, 16);
      // What the diamond and outs add: everything lit that the card without them doesn't have,
      // short of the frame's right edge (the card is wider).
      const added: [number, number, string][] = [];
      for (let y = 1; y < 15; y++)
        for (let x = 0; x < without.cols - 1; x++)
          if (String(fb.get(x, y)) !== String(without.get(x, y)))
            added.push([x, y, String(fb.get(x, y))]);
      for (let y = 1; y < 15; y++)
        for (let x = without.cols - 1; x < fb.cols - 1; x++)
          if (fb.isLit(x, y) && String(fb.get(x, y)) !== String(FRAME))
            added.push([x, y, String(fb.get(x, y))]);
      const of = (c: readonly number[]) => added.filter(([, , k]) => k === String(c));
      const yellow = of(COLORS.secondary);
      const muted = of(COLORS.muted);
      expect(yellow).toHaveLength(taken * 13);
      expect(muted).toHaveLength((3 - taken) * 8);
      // The diamond's rows: its top with the status text's (row 4), 8 rows tall.
      const ys = [...yellow, ...muted].map(([, y]) => y);
      expect([Math.min(...ys), Math.max(...ys)]).toEqual([4, 11]);
      // 2x2 out lights, one per out, centered on the diamond (rows 7 and 8).
      const lit = of(COLORS.text);
      expect(lit).toHaveLength(outs * 4);
      expect([...new Set(lit.map(([, y]) => y))]).toEqual([7, 8]);
    }
  });

  it("uses the base sprites: filled 5x5 when taken, outlined when empty", () => {
    expect(BASES.large.taken.pixels).toHaveLength(13);
    expect(BASES.large.empty.pixels).toHaveLength(8);
    expect(BASES.small.taken.pixels).toHaveLength(5);
  });

  it("widens the card by the diamond and outs only when the item has them", () => {
    const { bases: _, outs: __, ...plain } = MLB_LIVE;
    const w = (game: GameItem, rows: 16 | 32) => gameCard(game, ctx(rows)).width;
    const statusEnd = COLUMN + 5 + status32(MLB_LIVE);
    const detail = measureType("2-1 COUNT", ladder.title);
    expect(w(plain, 32)).toBe(COLUMN + Math.max(5 + status32(MLB_LIVE), detail) + 4);
    expect(w(MLB_LIVE, 32)).toBe(
      COLUMN + Math.max(statusEnd - COLUMN + 4 + 13 + 3 + 11, detail) + 4,
    );
    const { outs: ___, ...basesOnly } = MLB_LIVE;
    expect(w(basesOnly, 32)).toBe(COLUMN + Math.max(statusEnd - COLUMN + 4 + 13, detail) + 4);
    const { bases: _b, outs: _o, ...bare } = MLB_LOADED;
    for (const rows of [16, 32] as const)
      expect(w(MLB_LOADED, rows)).toBeGreaterThan(w(bare, rows));
    // Not before or after the game, whatever the item carries.
    for (const state of ["pre", "post"] as const) {
      for (const rows of [16, 32] as const)
        expect(w({ ...MLB_LIVE, state }, rows)).toBe(w({ ...plain, state }, rows));
    }
  });

  it("draws them on the one-line card after the status", () => {
    const { card, fb } = drawn(MLB_LOADED, 16);
    // Bases loaded: three yellow bases, two of three outs lit, at the card's right end.
    const right = card.width - 4;
    const ox = right - 8;
    expect(fb.get(ox, 7)).toEqual([...COLORS.text]);
    expect(fb.get(ox + 3, 7)).toEqual([...COLORS.text]);
    expect(fb.get(ox + 6, 7)).toEqual(FRAME);
    // The 5x5 bases (#256), each base's center, the diamond's top on row 4.
    const bx = ox - 3 - 13;
    for (const [x, y] of [
      [bx + 8 + 2, 4 + 3 + 2],
      [bx + 4 + 2, 4 + 2],
      [bx + 2, 4 + 3 + 2],
    ] as const)
      expect(fb.get(x, y)).toEqual([...COLORS.secondary]);
  });

  it("matches its design reference, LED for LED", async () => {
    const { card, fb } = drawn(MLB_LIVE, 32);
    expect(mismatches(fb, await decodePng(baseballRef), [[3, 1, 14, 30]])).toEqual([]);
    expect(card.width).toBe(fb.cols);
  });
});

describe("the live dot pulses (#239)", () => {
  it("names the dot on live cards, on both boards, and nothing on others", () => {
    const at = (game: GameItem, rows: 16 | 32) => gameCard(game, ctx(rows)).pulses;
    const p32 = at(NFL_LIVE, 32)?.[0];
    const p16 = at(NFL_LIVE, 16)?.[0];
    expect(p32).toMatchObject({ y: 3, width: 3, height: 3 });
    expect(p16).toMatchObject({ y: 6, width: 3, height: 3 });
    // The rect is exactly the red dot.
    for (const [rows, p] of [
      [32, p32],
      [16, p16],
    ] as const) {
      if (!p) throw new Error("no pulse");
      const { fb } = drawn(NFL_LIVE, rows);
      for (let y = p.y - 1; y <= p.y + p.height; y++)
        for (let x = p.x - 1; x <= p.x + p.width; x++) {
          const inside = x >= p.x && x < p.x + p.width && y >= p.y && y < p.y + p.height;
          expect(String(fb.get(x, y)) === String(COLORS.down), `${x},${y}`).toBe(inside);
        }
    }
    for (const game of [NFL_PRE, NFL_FINAL])
      for (const rows of [16, 32] as const) expect(at(game, rows)).toBeUndefined();
  });
});

describe("the red zone (#258)", () => {
  /** The colors of the LEDs lit in the live column's situation (Title, rows 11 to 20). */
  function situation(game: GameItem): Set<string> {
    const { fb } = drawn(game, 32);
    const colors = new Set<string>();
    for (let y = 11; y < 21; y++)
      for (let x = 40; x < fb.cols - 1; x++) if (fb.isLit(x, y)) colors.add(String(fb.get(x, y)));
    return colors;
  }

  it("draws the down and distance red in the red zone, yellow out of it", () => {
    expect(situation(NFL_LIVE)).toEqual(new Set([String(COLORS.secondary)]));
    expect(situation(NFL_RED_ZONE)).toEqual(new Set([String(COLORS.down)]));
    // Nothing else changes: the same card but for those LEDs.
    const live = drawn({ ...NFL_RED_ZONE, redZone: false }, 32).fb;
    const red = drawn(NFL_RED_ZONE, 32).fb;
    expect(red.cols).toBe(live.cols);
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < red.cols; x++)
        if (y < 11 || y > 20) expect(red.get(x, y), `${x},${y}`).toEqual(live.get(x, y));
  });

  it("gives both situation lines red in the red zone: down and distance, and yard line", () => {
    expect(situationColors(NFL_RED_ZONE)).toEqual({ detail: COLORS.down, subDetail: COLORS.down });
    expect(situationColors(NFL_LIVE)).toEqual({
      detail: COLORS.secondary,
      subDetail: COLORS.muted,
    });
    expect(situationColors({ ...NFL_RED_ZONE, redZone: false })).toEqual(situationColors(NFL_LIVE));
  });
});
