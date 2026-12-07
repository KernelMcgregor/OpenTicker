import { describe, expect, it } from "vitest";
import manifest from "../plugin.json" with { type: "json" };
import {
  addDays,
  DayBoards,
  dayWindow,
  localDay,
  MAX_FUTURE_DAYS,
  MAX_PAST_DAYS,
  windowDays,
} from "./days";

const NEW_YORK = "America/New_York";
const at = (iso: string) => Date.parse(iso);
const NHL = { sport: "hockey", id: "nhl" } as const;

describe("dayWindow", () => {
  it("is last night and today without a window (#248)", () => {
    expect(dayWindow(undefined)).toEqual({ pastDays: 1, futureDays: 0 });
    expect(dayWindow(null)).toEqual({ pastDays: 1, futureDays: 0 });
  });

  it("takes whole days within plugin.json's bounds, a missing one at its default", () => {
    expect(dayWindow({ pastDays: 0, futureDays: 2 })).toEqual({ pastDays: 0, futureDays: 2 });
    expect(dayWindow({ futureDays: 3 })).toEqual({ pastDays: 1, futureDays: 3 });
    expect(dayWindow({ pastDays: 99, futureDays: -1 })).toEqual({
      pastDays: MAX_PAST_DAYS,
      futureDays: 0,
    });
    expect(dayWindow({ pastDays: 1.5, futureDays: "2" })).toEqual({ pastDays: 1, futureDays: 0 });
  });

  it("matches plugin.json's configSchema", () => {
    const { pastDays, futureDays } = manifest.configSchema.properties.window.properties;
    expect(pastDays.maximum).toBe(MAX_PAST_DAYS);
    expect(futureDays.maximum).toBe(MAX_FUTURE_DAYS);
  });
});

describe("days", () => {
  it("counts the local day, as ESPN's dates parameter writes it", () => {
    // 03:00Z on Dec 7 is still the evening of Dec 6 in New York.
    expect(localDay(at("2026-12-07T03:00Z"), NEW_YORK)).toBe("20261206");
    expect(localDay(at("2026-12-07T03:00Z"), "UTC")).toBe("20261207");
  });

  it("steps across months and years", () => {
    expect(addDays("20261231", 1)).toBe("20270101");
    expect(addDays("20261201", -1)).toBe("20261130");
    expect(addDays("20260301", -1)).toBe("20260228");
  });

  it("reads past days only from 05:00, when last night's games are over", () => {
    const window = { pastDays: 2, futureDays: 2 };
    expect(windowDays(window, at("2026-12-06T09:59Z"), NEW_YORK)).toEqual({
      today: "20261206",
      past: [],
      future: ["20261207", "20261208"],
    });
    expect(windowDays(window, at("2026-12-06T10:00Z"), NEW_YORK)).toEqual({
      today: "20261206",
      past: ["20261205", "20261204"],
      future: ["20261207", "20261208"],
    });
  });
});

describe("DayBoards", () => {
  it("keeps a day's board for the day it was read on only", () => {
    const boards = new DayBoards();
    boards.set(NHL, "20261205", "20261206", []);
    expect(boards.get(NHL, "20261205", "20261206")).toEqual([]);
    expect(boards.get({ sport: "hockey", id: "ahl" }, "20261205", "20261206")).toBeUndefined();
    // Read again the next day: a schedule may have moved.
    expect(boards.get(NHL, "20261205", "20261207")).toBeUndefined();
  });

  it("forgets days out of the window", () => {
    const boards = new DayBoards();
    boards.set(NHL, "20261205", "20261206", []);
    boards.set(NHL, "20261207", "20261206", []);
    boards.keep(["20261207"]);
    expect(boards.get(NHL, "20261205", "20261206")).toBeUndefined();
    expect(boards.get(NHL, "20261207", "20261206")).toEqual([]);
  });
});
