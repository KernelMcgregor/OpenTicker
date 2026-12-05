import { fakeContext } from "@openticker/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import manifest from "../plugin.json" with { type: "json" };
import clocks, { type ClocksConfig, MAX_LABEL } from "./index";

const run = (config: ClocksConfig) => {
  const ctx = fakeContext({ now: 1_700_000_000_000 });
  return clocks.fetch(ctx, config).then((result) => ({ ctx, result }));
};

describe("clocks plugin", () => {
  it("matches its plugin.json, which allows no network", () => {
    expect(clocks.id).toBe(manifest.id);
    expect(manifest.hosts).toEqual([]);
  });

  it("returns one clock item per zone, without touching the network", async () => {
    const { ctx, result } = await run({
      zones: [
        { label: "NYC", tz: "America/New_York" },
        { label: "ROME", tz: "Europe/Rome", hour12: true },
      ],
    });
    expect(result.items).toEqual([
      {
        id: "clocks:America/New_York:NYC",
        source: "clocks",
        updatedAt: 1_700_000_000_000,
        kind: "clock",
        label: "NYC",
        tz: "America/New_York",
        hour12: false,
      },
      {
        id: "clocks:Europe/Rome:ROME",
        source: "clocks",
        updatedAt: 1_700_000_000_000,
        kind: "clock",
        label: "ROME",
        tz: "Europe/Rome",
        hour12: true,
      },
    ]);
    expect(result.nextRefreshMs).toBeUndefined();
    expect(ctx.requests).toEqual([]);
  });

  it("uses the module's 12 / 24-hour setting unless a zone sets its own", async () => {
    const { result } = await run({
      hour12: true,
      zones: [
        { label: "NYC", tz: "America/New_York" },
        { label: "LONDON", tz: "Europe/London", hour12: false },
      ],
    });
    expect(result.items.map((item) => item.kind === "clock" && item.hour12)).toEqual([true, false]);
  });

  it("asks for seconds only when they are on", async () => {
    const zones = [{ label: "UTC", tz: "UTC" }];
    const on = (await run({ seconds: true, zones })).result.items[0];
    const off = (await run({ seconds: false, zones })).result.items[0];
    const unset = (await run({ zones })).result.items[0];
    expect(on).toMatchObject({ kind: "clock", seconds: true });
    expect(off).not.toHaveProperty("seconds");
    expect(unset).not.toHaveProperty("seconds");
  });

  it("ignores settings of the wrong type", async () => {
    const { result } = await run({
      hour12: "yes",
      seconds: 1,
      zones: [{ label: "UTC", tz: "UTC", hour12: "no" }],
    } as unknown as ClocksConfig);
    expect(result.items[0]).toMatchObject({ hour12: false });
    expect(result.items[0]).not.toHaveProperty("seconds");
  });

  it("declares a strict schema whose default is New York, London and Tokyo", () => {
    const schema = manifest.configSchema;
    expect(schema.additionalProperties).toBe(false);
    expect(schema.properties.zones.items.additionalProperties).toBe(false);
    expect(schema.properties.zones.items.properties.label).toMatchObject({
      minLength: 1,
      maxLength: MAX_LABEL,
    });
    expect(schema.default.zones.map((zone) => zone.tz)).toEqual([
      "America/New_York",
      "Europe/London",
      "Asia/Tokyo",
    ]);
  });

  it("skips unknown time zones with a warning", async () => {
    const { ctx, result } = await run({
      zones: [
        { label: "MARS", tz: "Mars/Olympus" },
        { label: "TOKYO", tz: "Asia/Tokyo" },
      ],
    });
    expect(result.items.map((item) => item.id)).toEqual(["clocks:Asia/Tokyo:TOKYO"]);
    expect(ctx.warnings).toEqual(['skipping unknown time zone "Mars/Olympus"']);
  });

  it("caps labels by character", async () => {
    const { result } = await run({
      zones: [{ label: "  A VERY LONG CITY NAME INDEED ", tz: "UTC" }],
    });
    const [item] = result.items;
    if (item?.kind !== "clock") throw new Error("expected a clock");
    expect(item.label).toBe("A VERY LONG CITY");
    expect(item.label).toHaveLength(MAX_LABEL);
  });

  it("names a clock after its time zone's city when the label is blank", async () => {
    const { result } = await run({
      zones: [
        { label: "  ", tz: "America/New_York" },
        { label: "", tz: "UTC" },
      ],
    });
    expect(result.items.map((item) => item.kind === "clock" && item.label)).toEqual([
      "NEW YORK",
      "UTC",
    ]);
  });

  it("survives a malformed config", async () => {
    for (const config of [{}, { zones: "x" }, { zones: 5 }, { zones: [null, 3] }]) {
      expect((await run(config as unknown as ClocksConfig)).result.items).toEqual([]);
    }
  });
});
