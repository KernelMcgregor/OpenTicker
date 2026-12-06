// The ticker window: plain TypeScript and Canvas, no framework. `TapeView` (packages/core) draws
// the strip once into canvas tiles and scrolls it with a compositor transform in whole-LED steps,
// so nothing runs per frame (#135).
import {
  Compositor,
  DEFAULT_LED_STYLE,
  type LedRows,
  LedStrip,
  parseBdf,
  TapeView,
} from "@openticker/core";
import type { DisplayConfig, ItemsUpdate, TickerItem } from "@openticker/core/types";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import font5x7 from "../../../../assets/fonts/5x7.bdf?raw";
import font9x15 from "../../../../assets/fonts/9x15.bdf?raw";
import { startPluginHost } from "../plugin-host/host";
import { DEMO_ITEMS } from "./demo-items";
import { fontFor, ledRows, ledStyle, unsupported } from "./display";
import { ItemStore } from "./item-store";
import { enableWindowDrag } from "./window-drag";

/** Carries a source's items from the core. Keep in step with `ITEMS_EVENT` in src-tauri/src/lib.rs. */
const ITEMS_EVENT = "items:updated";

/** Carries the `display` section of config.json. Keep in step with `DISPLAY_EVENT` in lib.rs. */
const DISPLAY_EVENT = "config:display";

const FONTS = { "5x7": font5x7, "9x15": font9x15 } as const;

/** A view of a board `rows` LEDs tall, with the right font. */
function makeView(rows: LedRows): TapeView {
  return new TapeView(
    document.body,
    new LedStrip(parseBdf(FONTS[fontFor(rows)]), rows),
    () =>
      new Compositor((width, height) => {
        const layer = new OffscreenCanvas(width, height);
        const ctx = layer.getContext("2d");
        if (!ctx) throw new Error("no 2D offscreen canvas");
        return { image: layer, ctx };
      }),
    DEFAULT_LED_STYLE,
  );
}

/** The spec's default board: 32 LED rows (ADR 0017). Config can change it (applyDisplay). */
let rows: LedRows = 32;
let view = makeView(rows);

// In the app, items come from the core (below); in a plain browser (screenshots), demo items.
const inTauri = "__TAURI_INTERNALS__" in window;
let items: Parameters<TapeView["layout"]>[0] = inTauri ? [] : DEMO_ITEMS;
/** Items whose source's data has gone stale: drawn dimmed (design.md). */
let stale: ReadonlySet<TickerItem> = new Set();
/** Items from the core, by source (filled in Tauri, below). */
const store = new ItemStore();
view.layout(items);

/** Lays the strip out again with the store's items, and which of them are stale now. */
function showStore(): void {
  items = store.items();
  stale = store.stale(Date.now());
  view.layout(items, new Date(), stale);
  // A clock may have turned seconds on or off: tick at the new rate from now.
  if (view.tickMs !== tickMs) scheduleTick();
}

/** The last warnings about unsupported settings, so each is reported when it changes. */
let notes = "";

/** Applies config.json's display settings: in place, or with a new board if the height changed. */
function applyDisplay(display: DisplayConfig): void {
  const now = unsupported(display);
  if (now.join() !== notes) for (const note of now) console.warn(`config.json: ${note}`);
  notes = now.join();
  const wanted = ledRows(display.ledRows) ?? rows;
  if (wanted !== rows) {
    rows = wanted;
    view.dispose();
    view = makeView(rows);
    applyPause();
    scheduleTick();
  }
  view.speed = display.speed;
  view.setStyle(ledStyle(display.led));
  view.layout(items, new Date(), stale);
}
window.addEventListener("resize", () => view.layout());

/** Moving to a monitor with another scale changes the pixel ratio without a resize event. */
function watchPixelRatio(): void {
  matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
    "change",
    () => {
      view.layout();
      watchPixelRatio();
    },
    { once: true },
  );
}
watchPixelRatio();

/**
 * Clocks show minutes, or seconds when asked: repaint when the shown time turns, so the default
 * board wakes once a minute. Data can also turn stale with no update.
 */
function everyTick(): void {
  const staleNow = store.stale(Date.now());
  const changed = staleNow.size !== stale.size || [...staleNow].some((item) => !stale.has(item));
  if (changed) showStore();
  else view.tick();
  scheduleTick();
}

let tickTimer: ReturnType<typeof setTimeout> | undefined;
/** The rate `tickTimer` was set for. */
let tickMs = 0;
function scheduleTick(): void {
  clearTimeout(tickTimer);
  tickMs = view.tickMs;
  tickTimer = setTimeout(everyTick, tickMs - (Date.now() % tickMs) + 20);
}
everyTick();

// Pause on hover (spec 2.1) and from the tray.
let hover = false;
let trayPaused = false;
const applyPause = () => view.setPaused(hover || trayPaused);
document.body.addEventListener("mouseenter", () => {
  hover = true;
  applyPause();
});
document.body.addEventListener("mouseleave", () => {
  hover = false;
  applyPause();
});

// Tauri only: the page also runs in a plain browser for screenshots and the playground.
if (inTauri) {
  // A click on an item with a link opens it (#39). The core looks the link up by id: the page
  // never hands it a URL.
  enableWindowDrag(document.body, (x, y) => {
    const item = view.itemAt(x, y);
    if (item?.url) {
      invoke("open_item", { source: item.source, id: item.id }).catch((err: unknown) =>
        console.warn("open failed", err),
      );
    }
  });
  const setTrayPaused = (paused: boolean) => {
    trayPaused = paused;
    applyPause();
    document.body.dataset.paused = String(paused);
  };
  // Pause from the tray (PAUSED_EVENT in src-tauri/src/tray.rs; keep the names in step), and the
  // current state on load, so a reloaded page matches the tray's checkmark (#100).
  // An event is newer than the startup reply, so once one arrives the reply is ignored.
  let heard = false;
  void listen<boolean>("ticker:paused", (event) => {
    heard = true;
    setTrayPaused(event.payload);
  });
  invoke<boolean>("ticker_paused")
    .then((paused) => {
      if (!heard) setTrayPaused(paused);
    })
    .catch((err: unknown) => console.error("reading the pause state failed", err));
}

if (inTauri) {
  // Items from the core: every update replaces its source's items. Listen first, then take the snapshot, so
  // nothing sent in between is missed; the store keeps whichever is newer.
  const relayout = (changed: boolean) => {
    if (changed) showStore();
  };
  void listen<ItemsUpdate>(ITEMS_EVENT, (event) => relayout(store.apply(event.payload)))
    .then(() => invoke<ItemsUpdate[]>("items_snapshot"))
    .then((snapshot) => relayout(store.applyAll(snapshot)))
    .catch((error: unknown) => console.error("receiving items failed:", error));

  // Display settings: on load (the defaults, if the core hasn't loaded the config yet; it sends
  // the real ones once it has) and on every change.
  // An event is newer than the startup reply (which may be the defaults), so once one arrives
  // the reply is ignored.
  let heardDisplay = false;
  void listen<DisplayConfig>(DISPLAY_EVENT, (event) => {
    heardDisplay = true;
    applyDisplay(event.payload);
  })
    .then(() => invoke<DisplayConfig>("display_config"))
    .then((display) => {
      if (!heardDisplay) applyDisplay(display);
    })
    .catch((error: unknown) => console.error("reading display settings failed:", error));

  // Plugins run in a worker; the core sends their fetches there (ADR 0014).
  startPluginHost().catch((error: unknown) =>
    console.error("the plugin host didn't start:", error),
  );
}
