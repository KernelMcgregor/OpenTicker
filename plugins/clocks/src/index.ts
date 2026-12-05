// The clocks plugin: one clock item per configured {label, tz}. No network; the renderer ticks
// the time itself, so this only re-emits the zones (refreshMs in plugin.json).
import { defineSource, type TickerItem } from "@openticker/plugin-sdk";

export interface ClockZone {
  readonly label: string;
  /** IANA time zone, e.g. "Europe/Rome". */
  readonly tz: string;
  readonly hour12?: boolean;
}

export interface ClocksConfig {
  readonly zones: readonly ClockZone[];
}

/** The longest label shown. */
export const MAX_LABEL = 16;

/** Whether `tz` is a time zone this runtime knows. */
function knownZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export default defineSource<ClocksConfig>({
  id: "clocks",
  async fetch(ctx, config) {
    const items: TickerItem[] = [];
    const zones = Array.isArray(config?.zones) ? config.zones : [];
    for (const zone of zones) {
      if (typeof zone?.tz !== "string" || !knownZone(zone.tz)) {
        ctx.log.warn(`skipping unknown time zone ${JSON.stringify(zone?.tz)?.slice(0, 64)}`);
        continue;
      }
      // By code point, so a cap never splits a character.
      const label = Array.from(String(zone.label ?? "").trim())
        .slice(0, MAX_LABEL)
        .join("");
      items.push({
        id: `clocks:${zone.tz}:${label}`,
        source: "clocks",
        updatedAt: ctx.now(),
        kind: "clock",
        label,
        tz: zone.tz,
        hour12: zone.hour12 ?? false,
      });
    }
    return { items };
  },
});
