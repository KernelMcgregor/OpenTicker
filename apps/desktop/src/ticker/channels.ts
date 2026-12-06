// The channels the board plays (docs/design.md, Channels; ADR 0019): the core sends the enabled
// modules in config.json's order, each with its label and color (`config:channels`); this pairs
// each with its source's items. Pure, so it's tested without a window. Which channels are empty
// is the view's to decide: it lays them out.
import { type Channel, COLORS, ledSafe, parseHex } from "@openticker/core";
import type { ChannelConfig, TickerItem } from "@openticker/core/types";

/** Where the items come from: the store, by source. */
export interface ItemsBySource {
  itemsOf(source: string): readonly TickerItem[];
}

/**
 * `configs` as channels, in order, each with its source's items; those in `stale` draw dimmed.
 * A color that isn't `#rrggbb` reads as white; a dark one is lifted so it shows on black.
 */
export function boardChannels(
  configs: readonly ChannelConfig[],
  items: ItemsBySource,
  stale: ReadonlySet<TickerItem>,
): Channel[] {
  const seen = new Set<string>();
  return configs.flatMap((config) => {
    // One channel per source: the core never sends one twice, but the page doesn't rely on it.
    if (seen.has(config.source)) return [];
    seen.add(config.source);
    return [
      {
        key: config.source,
        label: config.label,
        short: config.short,
        color: ledSafe(parseHex(config.color) ?? COLORS.text),
        items: items.itemsOf(config.source),
        stale,
      },
    ];
  });
}
