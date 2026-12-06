// The ticker's items, by source: each `items:updated` replaces its source's items whole. Pure, so
// it's tested without Tauri.
import type { ItemsUpdate, TickerItem } from "@openticker/core/types";

export class ItemStore {
  /** The latest update per source, in the order sources first arrived. */
  private readonly sources = new Map<string, ItemsUpdate>();

  /**
   * Applies `update` unless the store already has it, or a newer one, for its source (a snapshot
   * and an event can race, usually carrying the same update). Newer means published later
   * (`seq`), never fetched later: the wall clock can go back, and cached items republished after
   * a source comes back on are newer than the update that cleared it (#164). Returns whether
   * anything changed.
   */
  apply(update: ItemsUpdate): boolean {
    const current = this.sources.get(update.source);
    if (current && current.seq >= update.seq) return false;
    this.sources.set(update.source, update);
    return true;
  }

  /** Applies several updates; returns whether any changed the store. */
  applyAll(updates: readonly ItemsUpdate[]): boolean {
    let changed = false;
    for (const update of updates) changed = this.apply(update) || changed;
    return changed;
  }

  /** The items of every source whose data has gone stale by `now` (ms): drawn dimmed. */
  stale(now: number): Set<TickerItem> {
    const stale = new Set<TickerItem>();
    for (const update of this.sources.values()) {
      if (now >= update.staleAfter) for (const item of update.items) stale.add(item);
    }
    return stale;
  }

  /** `source`'s items, the same array until its next update (so a channel's layout is reused). */
  itemsOf(source: string): readonly TickerItem[] {
    return this.sources.get(source)?.items ?? [];
  }

  /** Every item, source by source in arrival order (the strip; the board plays channels, #63). */
  items(): TickerItem[] {
    return [...this.sources.values()].flatMap((update) => update.items);
  }
}
