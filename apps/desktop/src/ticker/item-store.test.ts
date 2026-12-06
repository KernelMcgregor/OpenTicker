import type { ItemsUpdate, TickerItem } from "@openticker/core/types";
import { describe, expect, it } from "vitest";
import { ItemStore } from "./item-store";

const item = (id: string, source: string): TickerItem => ({
  id,
  source,
  updatedAt: 1,
  kind: "text",
  text: id,
});

/** An update published `seq`-th, fetched at `fetchedAt` (the same unless a test says). */
const update = (source: string, ids: string[], seq: number, fetchedAt = seq): ItemsUpdate => ({
  source,
  items: ids.map((id) => item(id, source)),
  fetchedAt,
  staleAfter: fetchedAt + 1000,
  cached: false,
  seq,
});

const ids = (store: ItemStore) => store.items().map((i) => i.id);

describe("ItemStore", () => {
  it("lists sources in the order they first arrived", () => {
    const store = new ItemStore();
    store.apply(update("clocks", ["c1", "c2"], 1));
    store.apply(update("weather", ["w1"], 2));
    store.apply(update("clocks", ["c3"], 3));
    expect(ids(store)).toEqual(["c3", "w1"]);
  });

  it("replaces a source's items whole, including with none", () => {
    const store = new ItemStore();
    store.apply(update("news", ["a", "b"], 1));
    expect(store.apply(update("news", [], 2))).toBe(true);
    expect(ids(store)).toEqual([]);
  });

  it("never lets an earlier-published update replace a later one", () => {
    const store = new ItemStore();
    store.apply(update("clocks", ["new"], 20));
    expect(store.apply(update("clocks", ["old"], 10))).toBe(false);
    expect(ids(store)).toEqual(["new"]);
  });

  it("orders by publication, not fetch time (#164)", () => {
    const store = new ItemStore();
    // Cleared when turned off, then its cached (earlier-fetched) items republished on re-enable.
    store.apply(update("clocks", [], 5, 2_000));
    expect(store.apply(update("clocks", ["cached"], 6, 1_000))).toBe(true);
    expect(ids(store)).toEqual(["cached"]);
  });

  it("merges a snapshot that races with events", () => {
    const store = new ItemStore();
    store.apply(update("clocks", ["event"], 30));
    const changed = store.applyAll([update("clocks", ["snap"], 25), update("news", ["n"], 5)]);
    expect(changed).toBe(true);
    expect(ids(store)).toEqual(["event", "n"]);
    expect(store.applyAll([update("clocks", ["older"], 1)])).toBe(false);
    // The same update twice (event and snapshot) lays the strip out once.
    expect(store.apply(update("news", ["n"], 5))).toBe(false);
  });

  it("knows which items are stale", () => {
    const store = new ItemStore();
    store.apply(update("clocks", ["c"], 1, 1_000)); // stale after 2000
    store.apply(update("news", ["n"], 2, 5_000)); // stale after 6000
    const ids = (now: number) => [...store.stale(now)].map((i) => i.id);
    expect(ids(1_999)).toEqual([]);
    expect(ids(2_000)).toEqual(["c"]);
    expect(ids(6_000)).toEqual(["c", "n"]);
    // Fresh data clears it.
    store.apply(update("clocks", ["c2"], 3, 7_000));
    expect(ids(7_500)).toEqual(["n"]);
  });

  it("gives a source's items as the same array until its next update", () => {
    const store = new ItemStore();
    store.apply(update("clocks", ["c1"], 1));
    const first = store.itemsOf("clocks");
    store.apply(update("weather", ["w1"], 2));
    expect(store.itemsOf("clocks")).toBe(first);
    store.apply(update("clocks", ["c2"], 3));
    expect(store.itemsOf("clocks").map((i) => i.id)).toEqual(["c2"]);
    expect(store.itemsOf("none")).toEqual([]);
  });
});
