// The channels the board plays (docs/design.md, Channels; ADR 0019): the core sends the enabled
// modules in config.json's order, each with its label and color (`config:channels`); this pairs
// each with its source's items. A source whose label lists groups plays one channel per item
// `group` instead (one per league, ADR 0032). Pure, so it's tested without a window. Which
// channels are empty is the view's to decide: it lays them out.
import { type Channel, COLORS, ledSafe, parseHex } from "@openticker/core";
import type { ChannelConfig, GroupLabel, TickerItem } from "@openticker/core/types";

/** Where the items come from: the store, by source. */
export interface ItemsBySource {
  itemsOf(source: string): readonly TickerItem[];
}

/** The longest name drawn down the side label, and on the 16-row board (`MAX_CHANNEL_LABEL`
 * and `MAX_CHANNEL_SHORT` in manifest.rs). */
const MAX_LABEL = 8;
const MAX_SHORT = 4;

/** The most channels one source's groups play, as many as `plugin.json` may label (`MAX_GROUPS`). */
const MAX_GROUP_CHANNELS = 32;

/**
 * Each items array split by group, in the order the groups first come. Kept per array, so a
 * group's items are the same array until its source's next update and its layout is reused.
 */
const splits = new WeakMap<readonly TickerItem[], Map<string | undefined, TickerItem[]>>();

function byGroup(items: readonly TickerItem[]): Map<string | undefined, TickerItem[]> {
  let split = splits.get(items);
  if (split === undefined) {
    split = new Map();
    for (const item of items) {
      const group = split.get(item.group);
      if (group) group.push(item);
      else split.set(item.group, [item]);
    }
    splits.set(items, split);
  }
  return split;
}

/** `#rrggbb` as an LED-safe color; anything else reads as white. */
const color = (hex: string) => ledSafe(parseHex(hex) ?? COLORS.text);

/**
 * `name` as a side label for a group the source didn't label: upper-cased, only what a label may
 * hold (capitals, digits, spaces, as `plugin.json` labels), cut to `max` characters.
 */
const cut = (name: string, max: number) =>
  name
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, "")
    .slice(0, max)
    .trim();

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
  return configs.flatMap((config): Channel[] => {
    // One channel per source: the core never sends one twice, but the page doesn't rely on it.
    if (seen.has(config.source)) return [];
    seen.add(config.source);
    const own = {
      key: config.source,
      label: config.label,
      short: config.short,
      color: color(config.color),
      stale,
    };
    if (config.groups === undefined) return [{ ...own, items: items.itemsOf(config.source) }];
    const labels = new Map<string, GroupLabel>(config.groups.map((g) => [g.group, g]));
    // A league with no games has no items, so no channel: the board skips it.
    const groups = [...byGroup(items.itemsOf(config.source))].slice(0, MAX_GROUP_CHANNELS);
    return groups.map(([group, grouped]): Channel => {
      if (group === undefined) return { ...own, items: grouped };
      const label = labels.get(group);
      return {
        key: `${config.source}/${group}`,
        label: label?.label ?? (cut(group, MAX_LABEL) || config.label),
        short: label?.short ?? (cut(group, MAX_SHORT) || config.short),
        color: label ? color(label.color) : own.color,
        items: grouped,
        stale,
      };
    });
  });
}
