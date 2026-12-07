import { describe, expect, it } from "vitest";
import { nextSessionChange, usMarketSession } from "./market-hours";
import { EARLY_CLOSES, HOLIDAYS, LISTED_THROUGH } from "./us-market-holidays";

/** A time written with its New York offset: `-05:00` in winter (EST), `-04:00` in summer (EDT). */
const at = (iso: string) => Date.parse(iso);

describe("usMarketSession", () => {
  it("is pre-market 4:00–9:30, open 9:30–16:00, after-hours 16:00–20:00 ET on a trading day", () => {
    const sessions: [string, string][] = [
      ["2026-12-08T00:00:00-05:00", "closed"],
      ["2026-12-08T03:59:59-05:00", "closed"],
      ["2026-12-08T04:00:00-05:00", "pre"],
      ["2026-12-08T09:29:59-05:00", "pre"],
      ["2026-12-08T09:30:00-05:00", "open"],
      ["2026-12-08T15:59:59-05:00", "open"],
      ["2026-12-08T16:00:00-05:00", "after"],
      ["2026-12-08T19:59:59-05:00", "after"],
      ["2026-12-08T20:00:00-05:00", "closed"],
      ["2026-12-08T23:59:59-05:00", "closed"],
    ];
    for (const [time, session] of sessions) expect(usMarketSession(at(time)), time).toBe(session);
  });

  it("follows New York's clock through daylight saving time", () => {
    // 9:30 EDT is 13:30 UTC; in winter 13:30 UTC is 8:30 EST, still pre-market.
    expect(usMarketSession(Date.UTC(2026, 5, 9, 13, 29))).toBe("pre");
    expect(usMarketSession(Date.UTC(2026, 5, 9, 13, 30))).toBe("open");
    expect(usMarketSession(Date.UTC(2026, 11, 8, 13, 30))).toBe("pre");
    expect(usMarketSession(Date.UTC(2026, 11, 8, 14, 30))).toBe("open");
    // The Monday after each switch.
    expect(usMarketSession(at("2026-03-09T09:30:00-04:00"))).toBe("open");
    expect(usMarketSession(at("2026-11-02T09:29:00-05:00"))).toBe("pre");
  });

  it("is closed all weekend", () => {
    for (const time of [
      "2026-12-12T05:00:00-05:00",
      "2026-12-12T10:00:00-05:00",
      "2026-12-13T17:00:00-05:00",
    ]) {
      expect(usMarketSession(at(time)), time).toBe("closed");
    }
  });

  it("is closed all day on every listed NYSE holiday, pre-market and after-hours too", () => {
    for (const day of HOLIDAYS) {
      for (const hour of ["05", "10", "17"]) {
        const time = Date.parse(`${day}T${hour}:00:00${nyOffset(day)}`);
        expect(usMarketSession(time), `${day} ${hour}:00`).toBe("closed");
      }
    }
  });

  it("closes at 13:00 on an early-close day, with after-hours until 17:00", () => {
    // The day after Thanksgiving, 2026.
    expect(usMarketSession(at("2026-11-27T09:00:00-05:00"))).toBe("pre");
    expect(usMarketSession(at("2026-11-27T12:59:59-05:00"))).toBe("open");
    expect(usMarketSession(at("2026-11-27T13:00:00-05:00"))).toBe("after");
    expect(usMarketSession(at("2026-11-27T16:59:59-05:00"))).toBe("after");
    expect(usMarketSession(at("2026-11-27T17:00:00-05:00"))).toBe("closed");
    // July 3rd, 2028, in summer time.
    expect(usMarketSession(at("2028-07-03T13:00:00-04:00"))).toBe("after");
  });

  it("knows the 2026 holidays the issue names: New Year's, Good Friday, Thanksgiving, Christmas", () => {
    for (const day of ["2026-01-01", "2026-04-03", "2026-07-03", "2026-11-26", "2026-12-25"]) {
      expect(HOLIDAYS.has(day), day).toBe(true);
    }
    // A Saturday New Year's Day (2028) isn't observed on the Friday before.
    expect(HOLIDAYS.has("2027-12-31")).toBe(false);
    expect(usMarketSession(at("2027-12-31T10:00:00-05:00"))).toBe("open");
  });
});

describe("nextSessionChange", () => {
  it("is the next 4:00, 9:30, 16:00 or 20:00 in New York on a trading day", () => {
    const changes: [string, string][] = [
      ["2026-12-08T03:50:00-05:00", "2026-12-08T04:00:00-05:00"],
      ["2026-12-08T04:00:00-05:00", "2026-12-08T09:30:00-05:00"],
      ["2026-12-08T10:00:00-05:00", "2026-12-08T16:00:00-05:00"],
      ["2026-12-08T16:30:00-05:00", "2026-12-08T20:00:00-05:00"],
      ["2026-12-08T20:30:00-05:00", "2026-12-09T00:00:00-05:00"],
      ["2026-06-09T09:00:00-04:00", "2026-06-09T09:30:00-04:00"],
    ];
    for (const [now, change] of changes) expect(nextSessionChange(at(now)), now).toBe(at(change));
  });

  it("is 13:00 then 17:00 on an early-close day", () => {
    expect(nextSessionChange(at("2026-11-27T10:00:00-05:00"))).toBe(
      at("2026-11-27T13:00:00-05:00"),
    );
    expect(nextSessionChange(at("2026-11-27T13:00:00-05:00"))).toBe(
      at("2026-11-27T17:00:00-05:00"),
    );
  });

  it("is midnight on a closed day, so the calendar is read again each day", () => {
    expect(nextSessionChange(at("2026-12-12T10:00:00-05:00"))).toBe(
      at("2026-12-13T00:00:00-05:00"),
    );
    expect(nextSessionChange(at("2026-12-25T03:00:00-05:00"))).toBe(
      at("2026-12-26T00:00:00-05:00"),
    );
  });

  it("is always later than now", () => {
    for (
      let t = at("2026-12-06T00:00:00-05:00");
      t < at("2026-12-14T00:00:00-05:00");
      t += 7 * 60_000
    ) {
      expect(nextSessionChange(t)).toBeGreaterThan(t);
    }
  });
});

describe("the holiday list", () => {
  const days = [...HOLIDAYS, ...EARLY_CLOSES];

  it("lists only weekdays, in order, none both a holiday and an early close, none past its end", () => {
    for (const day of days) {
      const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
      expect(weekday > 0 && weekday < 6, `${day} is a weekday`).toBe(true);
      expect(day <= LISTED_THROUGH, day).toBe(true);
    }
    expect([...HOLIDAYS]).toEqual([...HOLIDAYS].sort());
    expect([...EARLY_CLOSES]).toEqual([...EARLY_CLOSES].sort());
    for (const day of EARLY_CLOSES) expect(HOLIDAYS.has(day), day).toBe(false);
  });

  it("has nine or ten holidays a year, every year it covers", () => {
    const first = Number([...HOLIDAYS][0]?.slice(0, 4));
    for (let year = first; year <= Number(LISTED_THROUGH.slice(0, 4)); year++) {
      const count = [...HOLIDAYS].filter((day) => day.startsWith(`${year}-`)).length;
      expect(count, `${year}`).toBeGreaterThanOrEqual(9);
      expect(count, `${year}`).toBeLessThanOrEqual(10);
    }
  });

  it("is renewed before it runs out: this fails 90 days before LISTED_THROUGH", () => {
    // The real clock on purpose. Add the next years from nyse.com/markets/hours-calendars to
    // us-market-holidays.ts and move LISTED_THROUGH.
    const renewBy = Date.parse(`${LISTED_THROUGH}T00:00:00Z`) - 90 * 24 * 60 * 60_000;
    expect(
      Date.now(),
      `renew us-market-holidays.ts (listed through ${LISTED_THROUGH})`,
    ).toBeLessThan(renewBy);
  });
});

/** New York's UTC offset at noon there on `day`, as `-05:00` or `-04:00`. */
function nyOffset(day: string): string {
  const name = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    timeZoneName: "shortOffset",
  })
    .formatToParts(new Date(`${day}T17:00:00Z`))
    .find((part) => part.type === "timeZoneName")?.value;
  return name === "GMT-4" ? "-04:00" : "-05:00";
}
