# Open Ticker: product spec

The source of truth for what Open Ticker does. If code and this file disagree, this file wins until an ADR changes it (`docs/adr/`). Data sources live in [data-sources.md](data-sources.md), the build order in [build-plan.md](build-plan.md), the look in [design.md](design.md).

## Overview

Open Ticker is an open-source desktop app for Mac and Windows: a window you can resize to any shape that shows a live, LED-style feed of sports scores, betting lines, stocks, headlines, weather and world clocks. Every content type is a plugin, so anyone can add a new source by writing one small file.

**Goals**

- Any shape, any size: a thin strip across the top of the screen, a column down the side, a square on the desk, or the full screen.
- Looks like a real LED board by default (pixelated dot-matrix glyphs, flat bright dots, dim unlit pixels; glow optional), with a switch to a clean modern look.
- Three ways to show content: a smooth scroll, a static board, and paged cards with transitions.
- Everything is chosen in a settings window: which modules are on, which leagues, teams, tickers, feeds and cities.
- Adding a source takes one TypeScript file and no changes to the core.
- Runs entirely on free, no-key sources by default; every source can be swapped for another provider in settings.

**MVP scope** (the end of build-plan phase 7; [mvp-plan.md](mvp-plan.md)): times, headlines, sports (with ESPN's line), stocks and crypto, played as channels of cards on a full-color 32-row board in the Cards look, set up through `config.json`. Everything else in this spec (weather, prediction-market odds, Hacker News, the other three looks, the settings window, profiles, third-party plugins) comes after it, in the build plan's order.

**Non-goals for v1**

- Placing bets or linking to sportsbooks.
- Mobile apps, App Store distribution, or a hosted backend.
- Driving physical LED panels (it could come later, since the renderer is pixel-based).

**Guiding principles**

1. The renderer never knows where data came from. Plugins return typed items, and the renderer draws them.
2. Pixel-first rendering. Everything is drawn onto a virtual LED grid, then scaled up, so the LED look stays crisp at any window size.
3. Polling is adaptive and cached, so live games refresh fast while idle sources barely touch the network.
4. Config is a single human-readable file, so a setup can be shared or put under version control.

## How it runs

Open Ticker is a real desktop application, not a script you start from the terminal. You only use the command line while developing it; everyone else, including you day to day, double-clicks an app.

| Stage | What you do | What you get |
| --- | --- | --- |
| Developing | `pnpm tauri dev` in the project folder | The app opens and reloads instantly when you save a file |
| Using it yourself | `pnpm tauri build --bundles app,dmg`, then drag `Open Ticker.app` into Applications | A normal Mac app you launch from Spotlight or at login |
| Sharing it | Signed and notarized `.dmg` for Mac, `.msi` / `.exe` installer for Windows, built by GitHub Actions on each release tag | Anyone can install it without security warnings and gets auto-updates |

**What it feels like as an app**

1. No Dock icon and no app window in the app switcher: it lives in the menu bar (Mac) or system tray (Windows), like Bartender or Stats. On Mac this is Tauri's "accessory" activation policy (`LSUIElement`).
2. The menu-bar icon opens a small menu: Show / Hide ticker, Pause, Profile ▸, Settings…, Quit.
3. "Launch at login" is a checkbox in Settings, so after the first run it's always there.
4. The ticker window is the only thing on screen; settings open in a normal window when you ask for them.

**Why not a CLI or terminal ticker**

- A terminal can't draw a transparent, always-on-top, resizable window with LED dots and glow, which is the core of the idea.
- A background process with no UI would still need a window to draw into, which is exactly what the app is.

**An optional command-line companion (later)**

A small `openticker` command that talks to the running app over a local socket, for scripting and automation:

- `openticker say "Deploy finished" --for 30s` pushes a custom message onto the ticker.
- `openticker profile "Game day"` switches profiles.
- `openticker pause` / `resume`.
- The same commands work as `openticker://` links, so Shortcuts, Raycast or a cron job can drive the ticker.

## Feature spec

The app has one ticker window, one settings window and a tray / menu-bar icon. Everything below is v1 unless it is marked **later**.

### 1. The ticker window

1. Shape and size
   1. Frameless, resizable from every edge and corner, from 120 × 24 px up to full screen.
   2. The layout follows the aspect ratio automatically:
      1. Wider than 3:1 → **strip**: one row that scrolls horizontally.
      2. Taller than 1:3 → **column**: items stacked, scrolling up.
      3. In between → **board**: a grid of cards that page or stay put.
      4. The user can lock a layout in settings instead of using auto.
   3. Size snaps to whole LED pixels, so the dot grid never smears while resizing. Only whole LEDs show: what's left over (under one LED across, under a pixel per row down) is an even margin around them, so a resize at any speed never shows a partial LED. Once a hand resize settles, a `custom` window trims itself to whole LEDs at its pitch, keeping its top-left corner. Snap presets fill their work area and keep the margin (ADR 0028).
2. Placement
   1. Drag anywhere on the ticker to move it; hold a modifier key (⌥ / Alt) to stop clicks going through to items.
   2. Snap presets from the tray menu: top edge, bottom edge, left edge, right edge, centered square, full screen. Anywhere else the user drags it is "custom". The preset is `window.preset` in `config.json`: a snap saves it, a hand move or resize that leaves its rectangle (within 2 units) saves `custom`, and editing it moves the ticker. A preset other than `custom` re-snaps the ticker at every launch, on the monitor its restored placement is on, so it wins over the saved geometry (ADR 0012); `custom` keeps the saved geometry. Top and bottom strips are 96 pt high (96 logical pixels on Windows, times the display scale), so the default 32-row board draws at 3 pt per LED. They span the monitor's work area and are never thicker than a third of its width or taller than the work area. A fresh install (no `config.json`) starts as a top strip, so that is the default window (ADR 0027). Left and right columns are 240 pt wide.
   3. Always on top (toggle), visible on all Spaces / virtual desktops (toggle), multi-monitor aware.
   4. Click-through mode: the ticker ignores the mouse, so it can sit over other apps. Like the other window toggles it's saved in `config.json` and survives a restart; the tray menu, always reachable, is the way back.
   5. Remembers size, position and monitor per profile, saved shortly after each move and kept on-screen when monitors change (ADR 0012).
   6. **Later:** on Windows, dock as a real AppBar so maximized windows stop at its edge.
3. Appearance
   1. Background opacity 0–100%, and an optional frame / bezel that looks like an LED sign housing.
   2. Dark by default; LED color palette per theme.

### 2. Channels and looks

1. **Channels** (ADR 0019). Content plays as channels, one at a time: TIMES, NEWS, one per league (NFL, NCAAF, NBA, NCAAB, NHL, MLB…), STOCKS, CRYPTO, and later WEATHER, ODDS and others. A vertical label in the channel's color sits at the left edge. Channel order and on / off are the order of `modules` in config and each one's `enabled`; an empty channel (or one whose items have no card yet) is skipped. The 16- and 32-row boards play channels; the 8- and 64-row boards still show the plain strip until their looks are built (phase 8).
2. **Looks** (ADR 0020). The same channels can be shown four ways:
   1. **Cards** (default, MVP). A channel's cards hold, scroll left (speed in LEDs per second, default 32), stop with the last card at the right edge, hold, then the next channel slides up. The board never runs out into black.
   2. **Broadcast** (later). Pages of cards that fill the board flip in place, like a TV bottom line.
   3. **Tape** (later). Two bands scroll continuously and seamlessly, like an exchange crawl.
   4. **Sportsbook board** (later). Static columns updated in place, with rotation numbers; changed values flash.
3. **News pages.** Headlines don't scroll: each shows whole, in the largest font that fits, holds for 5 s plus 1 s per 40 characters (9 s at most), then fades (`docs/design.md`).
4. Pauses on hover. Reduce motion (later) swaps scrolling and slides for cuts.
5. Interruptions (later): score changes, final scores and big stock moves can briefly take over with a highlight animation. Each can be turned off. The core already finds the game ones (`score_changed`, `game_final`; see "Game events" below); the queue that plays them comes in phase 8 (#62).

### 3. Render styles

1. **LED (default).**
   1. Everything is drawn on a virtual pixel grid, 32 LED rows tall by default (16 for thin strips, 64 later), then scaled to fill the window. Items are drawn as cards: logo, stacked lines, one big number (`docs/design.md`, ADR 0017).
   2. Each lit pixel is drawn as a flat round or square dot; a soft glow (bloom) is optional and off by default (ADR 0013). Unlit dots stay faintly visible.
   3. Settings: dot shape (round / square), dot gap, glow strength, unlit brightness, color mode (full RGB by default, or single color amber / red / green / white), brightness.
   4. Bitmap fonts at fixed pixel heights (5, 7, 8 and 16 rows) so text looks like a real sign.
   5. Team logos and icons are down-sampled to the grid; weather icons are hand-drawn pixel sprites.
   6. Optional effects: a slight flicker, a scan-line, column-by-column wipe-ons.
2. **Clean.**
   1. Same layout engine, drawn with crisp vector text (system font or a chosen font), smooth gradients and full-resolution logos.
   2. Accent colors per team or per module.
3. Switching style is instant and keeps the same content and position.

### 4. Animations

1. Scroll uses a fixed-timestep loop at the display's refresh rate, moving in whole LED pixels in LED mode and sub-pixels in clean mode.
2. Transitions for paged mode: slide, push, wipe, dissolve-by-pixel, flip-dot flip, typewriter.
3. Update effects: number roll (odometer), flash on change, green / red pulse for stock moves, a goal / touchdown banner.
4. Respect the OS "reduce motion" setting: swap scrolling for paging and turn off flashes.

### 5. Content modules (built-in plugins)

1. **Sports scores**
   1. Leagues: NFL, NBA, MLB, NHL, college football and basketball, MLS, Premier League and other soccer leagues, more through config.
   2. Filters: all games, my teams only (`myTeamsOnly`), or my teams first. Each league is its own channel, in config order; in each, games with a followed team (`myTeams`: a bare abbreviation such as `"mia"` follows it in every league, `"nfl:mia"` only in that league) come first, then live games, then the rest by start time (ADR 0032).
   3. States:
      1. Upcoming: matchup, start time in local time, TV network, line if available.
      2. Live, by sport:
         1. Football: score, quarter, clock, down and distance ("2nd & 5 at DET 14"), possession marker, red-zone highlight, timeouts.
         2. Basketball: score, quarter, clock, bonus / fouls if available.
         3. Hockey: score, period, clock, power play if available.
         4. Baseball: score, inning and half, outs, balls and strikes, runners on base (as a pixel diamond).
         5. Soccer: score, minute, red cards.
      3. Final: score with winner highlighted, "F" or "F/OT"; "F/SO" after a shootout and "F/10" after extra innings, from the source's own note.
      4. Not played as scheduled (postponed, canceled, suspended, forfeit, abandoned): the game stays in its state and is shown with a short label ("PPD", "CANC", "SUSP", "FFT", "ABD") in muted text where the start time or score goes, with no score (ADR 0030).
   4. Time window: last night's results, today's games, and the next N days (`window: { pastDays, futureDays }`, up to 2 and 3; by default last night and today). Days are ESPN's (US Eastern); past days' finals show from the morning until the league's first game of the day starts.
2. **Betting lines**
   1. Sportsbook line per game from ESPN (spread, total, moneyline), plus prediction-market win probabilities from Kalshi or Polymarket (**later**: after the MVP), shown as a percentage or as American odds.
   2. Shown on upcoming game items, or as a separate "lines" ticker.
   3. Optional line-movement arrow since open (**later**).
3. **Stocks and crypto**
   1. Watchlist of symbols plus indexes, and a separate list of coins (one source: Yahoo, `BTC-USD`), played as the STOCKS and CRYPTO channels; price, change and percent change, colored green / red, with the company or coin logo.
   2. Market status: pre-market, open, after-hours, closed.
   3. Optional sparkline in board mode.
4. **Headlines**
   1. RSS / Atom feeds from Google News (any topic or search) and the outlets listed in `docs/data-sources.md`, whose hosts the headlines plugin declares; a feed on another site is added to that list on request (ADR 0025). OPML import (of feeds on those hosts); Hacker News (top, best, Show HN) **later**.
   2. Per-feed label and color; click a headline to open it in the browser.
   3. Dedupe across feeds, and keep only items newer than N hours.
5. **Weather** (**later**: after the MVP)
   1. One or more places: current temperature, condition icon, high / low, precipitation chance.
   2. °F / °C setting; optional short forecast card.
6. **World clocks**
   1. Any list of cities or time zones, each with a label; 12 / 24-hour setting (24-hour by default, per clock or for all); seconds optional (off by default; on, the board ticks every second).
   2. Optional "market open" and "day / night" indicator per city.
7. **Custom text**: fixed messages, countdowns ("Opening Day in 12 days"), dates.
8. **Later:** fantasy scores, calendar events, crypto via a separate source, sports standings, F1 / golf leaderboards, system stats, Home Assistant sensors.

### 6. Settings window

1. Tabs: Layout, Appearance, Modules, Sources and keys, Profiles, About.
2. Modules tab: each module has an on / off toggle, a drag handle to reorder, and its own options form built from the plugin's schema.
3. Live preview: changes apply to the ticker immediately.
4. Profiles: save sets of settings such as "Game day", "Work" and "Market hours", and switch from the tray menu.
5. **Later:** a schedule that switches profiles automatically (for example "Work" 9–5 on weekdays).
6. Import / export the config file.

### 7. Plugin system

1. A plugin is a folder with `plugin.json` (name, version, permissions, config schema) and an `index.ts` / `index.js`.
2. Plugins live in a user folder (`~/.openticker/plugins`) and hot-reload when files change.
3. Each plugin declares which domains it may call; the core does all network requests and caching for it.
4. The core ships a "Generic JSON" plugin: point it at a URL, map fields with JSONPath, and get ticker items without writing code.
5. **Later:** a community registry (a GitHub repo index) browsable from settings.

### 8. App behavior

1. Launch at login (toggle); tray / menu-bar icon with show / hide, pause, profile switch, settings, quit.
2. Global hotkey to show or hide the ticker.
3. Offline handling: show cached items marked as stale, and retry with backoff.
4. Low resource use: target under 2% of total CPU (all cores) while scrolling and under 150 MB of memory.
5. Auto-update from GitHub Releases (**later**, after code signing).

## Data sources

Every default source is free and needs no key; each module has swappable providers with a fallback chain. Defaults, alternates, odds, headlines and refresh rules: [data-sources.md](data-sources.md).

## Architecture

Open Ticker is a Tauri v2 app: a Rust core does all fetching, caching and scheduling, and two web views draw the ticker and the settings. Plugins are the only place that knows about any specific API.

![Open Ticker architecture: sources, Rust core, two webviews](images/architecture.png)

Data flows one way: sources → core (HTTP) → plugin worker (parse) → core (validate, cache) → `items:updated` (then any `game:event`) → ticker (ADR 0014). Settings flow back only through the config file.

### Stack

1. **Tauri v2** (Rust + system webview): small installers, native tray, global shortcuts, window control on Mac and Windows. Linux comes almost free.
2. **TypeScript** for the renderer, layout engine, settings UI and plugins.
3. **Rust crates:** `reqwest` (HTTP), `tokio` (async), `governor` (rate limits), `rusqlite` (cache), `keyring-core` with the macOS and Windows native stores (secrets in the OS keychain), `feed-rs` (RSS), `serde` + `ts-rs` (shared types).
4. **Tauri plugins:** global-shortcut, autostart, opener, updater. Window placement is saved by the core itself (ADR 0012).

### The item model

Every plugin returns a list of these. The renderer only knows this shape.

```ts
type TickerItem = {
  id: string;            // stable, e.g. "espn:nfl:401872932"
  source: string;        // plugin id
  group?: string;        // "NFL", "MARKETS", "NEWS"
  priority?: number;     // higher = shown first / may interrupt
  url?: string;          // click target
  updatedAt: number;
} & (
  | { kind: "game"; league: string; state: "pre" | "in" | "post";
      home: Team; away: Team; startTime: string;
      clock?: string; period?: string;   // "4:12", "Q3"; baseball "TOP 5"; soccer clock "66'"
      detail?: string;      // the situation: "2nd & 5", the count "2-1"
      subDetail?: string;   // its second line: "at DET 14", "1 out"
      possession?: "home" | "away"; bases?: [boolean, boolean, boolean];
      outs?: number; redZone?: boolean;
      line?: { spread?: string; total?: number; provider?: string };
      winProb?: { home: number; away: number; source: "kalshi" | "polymarket" };
      overtime?: boolean;
      finalNote?: string;     // how a final went past regulation: "SO", "2OT", "10"
      statusLabel?: string;   // not played as scheduled: "PPD", "CANC", "SUSP", "FFT", "ABD" (ADR 0030)
      broadcast?: string }    // one short TV network: "CBS"
  | { kind: "quote"; symbol: string; price: number; change: number; changePct: number; marketState: string;
      name?: string; marketCap?: number; logo?: string; rank?: number;
      crypto?: boolean }      // a coin: its card shows the name and 24H, no rank
  | { kind: "headline"; feed: string; title: string; age?: string;
      category?: "top" | "world" | "us" | "politics" | "business" | "tech" | "sports" | "unknown" }   // a name this version doesn't know reads as "unknown"
  | { kind: "weather"; place: string; temp: number; unit: "F" | "C"; icon: Icon; hi?: number; lo?: number }
  | { kind: "clock"; label: string; tz: string; hour12: boolean; seconds?: boolean }
  | { kind: "text"; text: string; icon?: Icon }
);
```

```ts
type Team = {
  id: string;            // stable within its league
  abbreviation: string;  // "NYG"
  name: string;          // "Giants"
  score?: number;
  color?: string;        // "#rrggbb", accent in the clean style
  alternateColor?: string; // "#rrggbb", secondary color
  logo?: string;         // team logo URL, http(s) only
  record?: string;       // win-loss record so far, e.g. "9-3"
  rank?: number;         // current poll or standings rank, e.g. AP Top 25
};
```

`updatedAt` is milliseconds since the Unix epoch. A weather item's `icon` (and a text item's optional one, not drawn yet: #173) is an `Icon`: `sun`, `moon`, `cloud`, `partly-cloudy`, `rain`, `snow`, `storm` or `fog`, the renderer's pixel sprites, generated as a TS union (ADR 0016). Any other name reads as `unknown` and draws no icon. A quote's `logo` is either a URL or a key into `docs/logos.md`. These types are defined once in Rust (`apps/desktop/src-tauri/src/model/`) and generated into `packages/core/src/generated/` (ADR 0010); the shapes above are what they generate.

New kinds can be added later; unknown kinds fall back to a `text` rendering so old versions never crash: the core turns an item of a kind it doesn't know into a `text` item from its first `title`, `text`, `label`, `name` or `headline` field (or drops it, if there is none), item by item, for plugin output and the cache alike.

### Game events

The core finds two events by comparing each fetched game item with its previous version (same source, same `id`), so every plugin that returns game items gets them, with nothing in the plugin (ADR 0031). Each goes to the ticker as a `game:event` (`GameEvent` in TS), right after the `items:updated` it came from. The core sends them for every game; the interruption queue (#62) chooses which to play (a followed team's, by type) and owns turning each off.

```ts
type GameEvent =
  | { kind: "score_changed"; item: TickerItem; side: "home" | "away"; score: number; previous: number }
  | { kind: "game_final"; item: TickerItem };   // item: the game as it is now
```

1. `score_changed`: a side's score went above the highest seen for it in this game. `score` is its new score, `previous` that highest. A correction that lowers a score never fires, nor does the score coming back to where it was. Not before the game (a game with no score yet counts as 0–0 while `pre`) or after its final. Both sides scoring between refreshes fire one each.
2. `game_final`: the game went from `in` to `post`. Once per game: a game seen final is remembered for a day after it was last seen, across module and page restarts (in memory, so not across an app restart). Never from `pre` straight to `post`.
3. Neither fires for a game with a `statusLabel` (postponed, canceled, suspended…; ADR 0030), whatever its state.
4. Nothing fires on first sight of a game, for cached items (at startup or when a module or the page restarts: they reset the source's baseline), or when the previous version had passed its `staleAfter` (the computer slept, or the source was failing). A game missing from an update (one league's request failed) is kept until its `staleAfter`, then forgotten.

### The plugin contract

```ts
// plugin.json: what the core trusts (ADR 0014)
{
  "id": "espn-scores",
  "name": "Sports scores (ESPN)",
  "module": "scores",
  "hosts": ["site.api.espn.com", "a.espncdn.com"],
  "needsKey": false,
  "refreshMs": 120000,
  "minRefreshMs": 10000,
  "channel": { "label": "SCORES", "short": "SCOR", "color": "#F0F0F5", "groups": [
    { "group": "NFL", "label": "NFL", "short": "NFL", "color": "#FF463C" },
    { "group": "NCAAF", "label": "NCAAF", "short": "CFB", "color": "#FFD600" } ] },
  "configSchema": { /* JSON Schema: leagues, myTeams, window, myTeamsOnly */ }
}

// index.ts: fetch and normalize, nothing else
export default defineSource({
  id: "espn-scores",
  async fetch(ctx, config) {
    const items = [];
    for (const league of config.leagues) {
      const data = await ctx.http.getJson(`https://site.api.espn.com/apis/site/v2/sports/${league.sport}/${league.id}/scoreboard`);
      items.push(...data.events.map(toGameItem));
    }
    return {
      items,
      nextRefreshMs: items.some(i => i.state === "in") ? 15_000 : 120_000,
    };
  },
});
```

- `channel` (optional) labels the module's channel on the board: `label` (1 to 8 capitals, digits or spaces), `short` for the 16-row board (1 to 4) and `color` (`#rrggbb`). Without it, the channel shows the module's name in white (ADR 0019). With `groups`, the plugin plays one channel per item `group` (one per league), in the order its items come, each labeled by its entry (`group`, `label`, `short`, `color`); a group not listed shows its own name in `color`, and a group with no items is skipped (ADR 0032).
- A plugin's config comes from `config.json`; until a user sets one, its `configSchema`'s standard `default` is used.
- `ctx.http` goes through the core (rate limits, cache, allowed hosts). Plugins run in a Web Worker with no `fetch`, DOM or Tauri access (ADR 0014).
- A plugin never reads a key: it names one in a request (`ctx.http.getJson(url, { auth: { secret: "apiKey", header: "X-Api-Key" } })`) and the core adds it from the keychain, for the plugin's declared hosts only (ADR 0008, ADR 0014).
- Built-in plugins use exactly this API, so they double as examples.

### The config file

One `config.json` in the app's config folder (on macOS `~/Library/Application Support/dev.openticker.desktop/`, on Windows `%APPDATA%\dev.openticker.desktop\`). It's defined in Rust and has a generated JSON Schema (`packages/core/src/generated/config.schema.json`; point `"$schema"` at it for editor checks). Every field has a default, so a partial file works; unknown fields are rejected so typos are reported (ADR 0015). The app writes the defaults if the file is missing, watches it, and applies a valid change live (modules and `display` now; `window` with #102 / #110). `display.ledRows` is 8, 16, 32 or 64; `style: "clean"` and modes other than `scroll` are accepted but not drawn yet (a warning is logged); an invalid file is reported and left alone while the app keeps the last good config. Keys never go in it, not even in a module's own settings (ADR 0008). When an update brings a new built-in module, it's added to an existing file once, on, with its defaults, and its id is recorded in `offeredModules`; a module you delete afterwards stays deleted (ADR 0024).

```json
{
  "window": { "preset": "top", "layout": "auto", "alwaysOnTop": true, "allSpaces": true, "clickThrough": false },
  "display": { "style": "led", "mode": "scroll", "speed": 32, "ledRows": 32,
               "led": { "color": "rgb", "dot": "square", "gap": 0.22, "glow": 0, "unlit": 0.05 } },
  "refreshSpeed": "normal",
  "modules": [
    { "plugin": "clocks", "enabled": true, "config": { "hour12": false, "seconds": false, "zones": [
        { "label": "NYC", "tz": "America/New_York", "hour12": true },
        { "label": "LONDON", "tz": "Europe/London" },
        { "label": "TOKYO", "tz": "Asia/Tokyo" } ] } },
    { "plugin": "espn-scores", "enabled": true, "config": {
        "leagues": [ { "sport": "football", "id": "nfl" }, { "sport": "hockey", "id": "nhl" } ],
        "myTeams": ["nyg", "nyr"], "window": { "pastDays": 1, "futureDays": 2 } } },
    { "plugin": "stocks", "provider": "yahoo", "fallback": ["finnhub"], "enabled": true, "config": {
        "symbols": ["SPY", "AAPL", "NVDA", "MSFT", "AMZN", "GOOGL", "TSLA"],
        "coins": ["BTC-USD", "ETH-USD", "SOL-USD", "XRP-USD", "DOGE-USD"] } },
    { "plugin": "odds", "provider": "kalshi", "fallback": ["polymarket"], "enabled": true, "config": { "leagues": ["nfl", "nhl"], "display": "percent" } },
    { "plugin": "weather", "provider": "open-meteo", "enabled": true, "config": { "places": ["New York", "Rome", "Tokyo"], "unit": "F" } },
    { "plugin": "rss-headlines", "enabled": true, "config": { "maxAgeHours": 12, "feeds": [
        { "tag": "AP", "url": "https://news.google.com/rss/search?q=when:24h+site:apnews.com&hl=en-US&gl=US&ceid=US:en", "category": "us" },
        { "tag": "BBC", "url": "https://feeds.bbci.co.uk/news/rss.xml", "category": "world" } ] } }
  ],
  "profiles": { "active": "default" }
}
```

### The LED rendering pipeline

1. **Layout:** items → cells. Each item kind has a layout per shape (strip, column, card), measured in LED units.
2. **Rasterize:** cells are drawn into the LED framebuffer with bitmap fonts, sprites and down-sampled logos.
3. **Animate:** the scroll offset or transition state moves the framebuffer window each frame, in whole LEDs.
4. **Composite:** the framebuffer becomes dots on screen (Canvas 2D first, WebGL shader later) with dot shape, gap, glow and unlit color.
5. **Clean style** skips steps 2 and 4 and draws the same cells with vector text at full resolution.

## Risks and open questions

The biggest risk is relying on ESPN's undocumented API. The adapter design and test fixtures keep the damage to one file if it changes.

| Risk | Impact | Mitigation |
| --- | --- | --- |
| ESPN changes or blocks its unofficial endpoints | Scores and lines stop | One adapter + saved-fixture tests; league fallbacks (NHL, MLB official APIs); a paid source as an optional plugin |
| Unofficial endpoints and terms of use (ESPN, Yahoo Finance, league feeds; Open-Meteo is non-commercial) | Fine for a free open-source app; blocks any paid version | Provider fallback chains; per-host rate budgets; personal-use defaults; revisit if the project ever charges money |
| Transparent / always-on-top quirks in bundled Mac builds and over full-screen apps | Ticker shows a white box or hides behind full-screen apps | Test release builds from phase 1; pin a known-good Tauri version |
| Canvas LED rendering too slow at full screen | Dropped frames, fan noise | Move the compositor to a WebGL shader (phase 2 v2); redraw only on change |
| Mac private API for transparency | No Mac App Store release | Distribute via GitHub and a website; this is normal for open-source Mac utilities |
| Third-party plugins running code | Security problem if a plugin is malicious | Sandbox, declared domains, user approval on install |
| Font and logo licensing | Can't ship some fonts; team logos are trademarks | Bundle only public-domain / OFL fonts; fetch logos at runtime rather than shipping them |

**Open questions**

- Settings UI framework: React, chosen for now (ADR 0009). Revisit only before Phase 9 (settings window) starts.
- Does the name "Open Ticker" clash with TICKR (open-tickr.net) or an existing repo or domain?
- Should Linux be supported from day one? Tauri makes it cheap, but transparency differs by desktop environment.
- Should a physical LED panel (Raspberry Pi) output be on the roadmap, sharing the same renderer?

**Future ideas**

- Fantasy league scores, calendar, Home Assistant sensors, F1 and golf leaderboards.
- Several ticker windows at once, each with its own profile.
- A community plugin registry and shareable theme packs (colors, fonts, frames).
- Sound cues for goals and touchdowns.
