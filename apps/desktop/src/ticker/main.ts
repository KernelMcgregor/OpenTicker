// The ticker window: plain TypeScript and Canvas, no framework. The board (board.ts) draws once
// into canvas tiles and moves them with compositor animations in whole-LED steps, so nothing runs
// per frame (#135): channels of cards on the 16- and 32-row boards (#63), the strip otherwise.
import { DEFAULT_LED_STYLE, type LedRows, type LedStyle, type LogoLookup } from "@openticker/core";
import type { ChannelConfig, DisplayConfig, ItemsUpdate, TickerItem } from "@openticker/core/types";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { startPluginHost } from "../plugin-host/host";
import { type Board, makeBoard, restyleBoard } from "./board";
import { boardChannels } from "./channels";
import { DEMO_CHANNELS, DEMO_ITEMS } from "./demo-items";
import { ledRows, ledStyle, unsupported } from "./display";
import { ItemStore } from "./item-store";
import { LogoStore } from "./logo-store";
import { enableWindowDrag } from "./window-drag";

/** Carries a source's items from the core. Keep in step with `ITEMS_EVENT` in src-tauri/src/lib.rs. */
const ITEMS_EVENT = "items:updated";

/** Carries the `display` section of config.json. Keep in step with `DISPLAY_EVENT` in lib.rs. */
const DISPLAY_EVENT = "config:display";

/** Carries the channels to play, in order. Keep in step with `CHANNELS_EVENT` in lib.rs. */
const CHANNELS_EVENT = "config:channels";

// In the app, items and channels come from the core (below); in a plain browser (screenshots),
// demo ones.
const inTauri = "__TAURI_INTERNALS__" in window;

/** Asks for a redraw once the logos ready in this moment are in: they tend to arrive together. */
let redrawQueued = false;
function redrawSoon(): void {
  if (redrawQueued) return;
  redrawQueued = true;
  setTimeout(() => {
    redrawQueued = false;
    board.redraw();
  }, 50);
}

/**
 * Card logos (#188): the core fetches them from the hosts the source declares; until one is ready
 * the card draws its placeholder. In a plain browser there's no core, so placeholders only.
 */
const logos = inTauri
  ? new LogoStore((source, url) => invoke<ArrayBuffer>("logo", { source, url }), redrawSoon)
  : undefined;
const logo: LogoLookup | undefined =
  logos && ((source, url, size, outline) => logos.get(source, url, size, size, outline));

/** The spec's default board: 32 LED rows (ADR 0017). Config can change it (applyDisplay). */
let rows: LedRows = 32;
let style: LedStyle = DEFAULT_LED_STYLE;
let board: Board = makeBoard(document.body, rows, style, logo);
/** Items from the core, by source (filled in Tauri, below). */
const store = new ItemStore();
/** The channels to play, in order, as the core last sent them. */
let channels: readonly ChannelConfig[] = inTauri ? [] : DEMO_CHANNELS;
if (!inTauri) {
  const sources = [...new Set(DEMO_ITEMS.map((item) => item.source))];
  store.applyAll(
    sources.map((source, i) => ({
      source,
      items: DEMO_ITEMS.filter((item) => item.source === source),
      fetchedAt: Date.now(),
      staleAfter: Number.MAX_SAFE_INTEGER,
      cached: false,
      seq: i + 1,
    })),
  );
}
/** Items whose source's data has gone stale: drawn dimmed (design.md). */
let stale: ReadonlySet<TickerItem> = new Set();

/** Shows the store's items and channels, and which items are stale now. */
function showStore(): void {
  const now = new Date();
  stale = store.stale(now.getTime());
  const content = {
    items: store.items(),
    channels: boardChannels(channels, store, stale),
    stale,
  };
  board.show(content, now);
  // A clock may have turned seconds on or off: tick at the new rate from now.
  if (board.tickMs !== tickMs) scheduleTick();
}

/** The last warnings about unsupported settings, so each is reported when it changes. */
let notes = "";

/** Applies config.json's display settings: in place, or with a new board if the height changed. */
function applyDisplay(display: DisplayConfig): void {
  const now = unsupported(display);
  if (now.join() !== notes) for (const note of now) console.warn(`config.json: ${note}`);
  notes = now.join();
  style = ledStyle(display.led);
  const wanted = ledRows(display.ledRows) ?? rows;
  const was = board;
  board = restyleBoard(board, rows, wanted, style, (n) => makeBoard(document.body, n, style, logo));
  rows = wanted;
  if (board !== was) applyPause();
  board.speed = display.speed;
  showStore();
}
window.addEventListener("resize", () => board.resize());

/** Moving to a monitor with another scale changes the pixel ratio without a resize event. */
function watchPixelRatio(): void {
  matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
    "change",
    () => {
      board.resize();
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
  else board.tick(new Date());
  scheduleTick();
}

let tickTimer: ReturnType<typeof setTimeout> | undefined;
/** The rate `tickTimer` was set for. */
let tickMs = 0;
function scheduleTick(): void {
  clearTimeout(tickTimer);
  tickMs = board.tickMs;
  tickTimer = setTimeout(everyTick, tickMs - (Date.now() % tickMs) + 20);
}
showStore();
everyTick();

// Pause on hover (spec 2.1) and from the tray.
let hover = false;
let trayPaused = false;
const applyPause = () => board.setPaused(hover || trayPaused);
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
    const item = board.itemAt(x, y);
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

  // The channels to play: on load and whenever modules are turned on or off or reordered. Like
  // the display settings, an event is newer than the startup reply.
  let heardChannels = false;
  void listen<ChannelConfig[]>(CHANNELS_EVENT, (event) => {
    heardChannels = true;
    channels = event.payload;
    showStore();
  })
    .then(() => invoke<ChannelConfig[]>("channels"))
    .then((list) => {
      if (heardChannels) return;
      channels = list;
      showStore();
    })
    .catch((error: unknown) => console.error("reading channels failed:", error));

  // Plugins run in a worker; the core sends their fetches there (ADR 0014).
  startPluginHost().catch((error: unknown) =>
    console.error("the plugin host didn't start:", error),
  );
}
