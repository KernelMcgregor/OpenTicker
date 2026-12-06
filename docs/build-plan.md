# Build plan

Build in thin, working phases. Each phase ends with something you can run, a green test suite and a merged PR. Don't start a phase until the previous one meets its **Done when**. Each phase is one GitHub milestone, and each numbered step under it is one issue (see `scripts/seed-issues.json`), so one step is roughly one PR.

The MVP is the end of phase 7: a full-color LED board you can leave on your screen all day, playing **times, headlines, sports, stocks and crypto** as channels of cards, the look in [design.md](design.md) and [design-refs/board-mockup.html](design-refs/board-mockup.html). Weather, prediction-market odds, Hacker News and every other source come after the MVP (phase 10). How we get there, and the open decisions on the way: [mvp-plan.md](mvp-plan.md).

**Re-planned 2026-12-05** around the card board (ADRs 0017–0020): phases 4–12 below replace the old phases 4–10. The GitHub milestones were re-sorted to match the same day.

**Status (2026-12-06):** Phases 0–6 are done (Phase 6's follow-ups are still open). Current phase: **Phase 7**.

## Phase 0 — Project setup (1–2 days)

The framework is already in the repo: `CLAUDE.md`, `.claude/` skills and agents, docs, ADRs, CI, empty package folders with READMEs. This phase turns it into a running app.

1. Push the repo to GitHub as `KernelMcgregor/OpenTicker`, then run `scripts/bootstrap-github.sh` once: it creates the labels, the milestones (one per phase) and the issues from `scripts/seed-issues.json`.
2. Scaffold the Tauri app inside `apps/desktop` with `pnpm create tauri-app@latest` (Tauri v2, Vite, TypeScript, React; ADR 0002, 0009).
   1. The settings window uses React. The ticker renderer is plain TypeScript + Canvas, no framework.
   2. Two windows in `tauri.conf.json`: `ticker` and `settings`.
3. Turn the empty packages into real workspace packages, each with a `package.json`, `tsconfig.json`, `src/index.ts` and one passing Vitest smoke test:
   1. `apps/desktop` — the Tauri app (`src-tauri` Rust core, `src/ticker` and `src/settings` web UI).
   2. `packages/core` — item types, layout engine, LED renderer (pure TS, testable in a browser).
   3. `packages/plugin-sdk` — types and helpers for plugin authors.
   4. `plugins/*` — the built-in plugins, written exactly like third-party ones. Start with `plugins/clocks` only.
4. Add each new TypeScript package to `pnpm-workspace.yaml`. Add a root `Cargo.toml` workspace that lists `apps/desktop/src-tauri`.
5. Tooling: Biome (lint + format), Vitest, `cargo fmt` / `clippy` / `test`. CI (`.github/workflows/ci.yml`) already runs them on macOS and Windows once the files exist.
6. Fill in the "Commands" section of `CLAUDE.md` with the real commands.
7. **Done when:** `pnpm tauri dev` opens an empty window on your Mac, `pnpm test` and `cargo test` pass, and CI is green on the PR.

## Phase 1 — Window shell (3–5 days)

1. Ticker window config: `decorations: false`, `transparent: true`, `alwaysOnTop: true`, `skipTaskbar: true`, `resizable: true`, `shadow: false`; set `macOSPrivateApi: true` for transparency on Mac.
2. Make the window draggable from anywhere (`data-tauri-drag-region` or `startDragging()` on mouse-down) and resizable from edges with an invisible 6 px hit border.
3. Tray / menu-bar icon (Tauri `TrayIconBuilder`) with Show / Hide, Pause, Settings, Quit.
4. Snap presets in Rust: read the current monitor's work area and set position and size for top, bottom, left, right, square and full screen.
5. Persist each window's size and position in desktop units (points on macOS), kept on-screen when monitors change (ADR 0012; the first version used `tauri-plugin-window-state`, which restored off-screen on mixed-DPI Macs).
6. Toggles: always on top, all Spaces (`setVisibleOnAllWorkspaces`), click-through (`setIgnoreCursorEvents`).
7. Global hotkey with `tauri-plugin-global-shortcut`; launch at login with `tauri-plugin-autostart`.
8. Test a release build (`tauri build`) early, because transparency bugs have shown up only in bundled Mac builds.
9. **Done when:** a transparent, frameless window can be dragged, resized and snapped to any edge, and survives a restart.

## Phase 2 — LED renderer (1–2 weeks)

0. Define the shared item model (see `docs/spec.md`, Architecture) in Rust with `serde` and generate TypeScript types from it with `ts-rs` (ADR 0010). Add a CI check that the generated files are current (`pnpm gen:types && git diff --exit-code`). This comes first because the renderer draws `TickerItem`s.
1. Virtual framebuffer: a `Uint8ClampedArray` of RGB per LED, sized `cols × rows`. Rows come from settings (8 / 16 / 32); cols = window width ÷ LED pitch.
2. Bitmap text:
   1. Load BDF fonts (the format the Pi LED projects use) and parse them once into glyph bitmaps.
   2. Fonts: the X11 misc-fixed sizes (4×6, 5×7, 6×10, 9×15, public domain) are the type ladder (`docs/design.md`, Type). #120 compared the public-domain and OFL sign fonts and found none better; whether headlines use Jersey 10 (OFL) is the owner's decision in #205.
   3. `drawText(fb, x, y, text, font, color)` returns the width in LEDs, so layout can measure before drawing.
3. Sprites: a tiny format for 8×8 / 16×16 icons (weather, arrows, possession ball, baseball diamond) defined as strings of pixels in code.
4. Image down-sampling: a pure, area-weighted down-sample of decoded RGBA pixels to the grid, thresholded into a shape for single-color mode. The loader decodes the image (the core fetches the bytes, ADR 0005; the ticker decodes them, e.g. with `createImageBitmap` at a capped size).
5. Compositor (the "look"):
   1. **v1, Canvas 2D:** for each LED, draw a filled circle or square at its pitch; unlit LEDs get the dim color. Dots are flat by default (ADR 0013); the optional glow is drawn under them from a one-pixel-per-LED layer scaled up with smoothing (#133 makes it work in WKWebView).
   2. **v2, WebGL fragment shader:** upload the framebuffer as a texture and draw dot shape, gap, glow and unlit brightness in one pass. This keeps full-screen boards smooth.
6. Clean mode: the same layout calls, routed to a vector backend that draws real text with `fillText` at full resolution.
7. Frame loop: `requestAnimationFrame` with a fixed scroll speed in LEDs per second; only redraw when something moved or changed.
8. A dev-only "playground" page that shows sample items in every layout, style and size.
   1. Add a `/perf` page that shows CPU and fps for a scrolling strip and a full-screen board (the budget in `CLAUDE.md`).
   2. Golden-image snapshot tests: render fixed items at fixed sizes in both styles and compare with committed PNGs (Vitest + a headless browser).
9. **Done when:** a hard-coded list of fake items scrolls smoothly as an amber LED strip and as a clean strip, at sizes from 24 px tall to full screen.

## Phase 3 — Data core in Rust (1 week)

The item model that used to be step 1 is now Phase 2, step 0, so this list starts at 2 (the issues keep their step numbers).

2. HTTP client: `reqwest` with timeouts, `ETag` / `If-Modified-Since`, gzip, and a per-host rate limiter (`governor`).
3. Disk cache: SQLite via `rusqlite` or one JSON file per source in the app data folder, storing the response and fetch time.
4. Scheduler: one async task per enabled source on `tokio`; each source returns its next refresh interval, so live games can speed up and idle sources slow down.
5. Secrets: API keys stored in the OS keychain with `keyring-core` and the native macOS / Windows stores (the pieces of the `keyring` crate), never in the config file.
5a. Plugin host v0 (ADR 0014): built-in plugins run in a Web Worker in the ticker window; the scheduler asks it to run a plugin's `fetch`, and `ctx.http` calls go to Rust, which checks the plugin's `plugin.json` hosts and fetches through the shared client. Sub-steps: the manifest in Rust (#117), the SDK's `defineSource()` and `ctx` (#152), the Rust bridge (#153), the worker host (#154).
6. Event bus: the core emits `items:updated` with the source id and its items; the ticker window subscribes with `listen()`.
7. Config: one `config.json` in the app config folder, validated on load, watched for changes and re-applied live.
8. Fixture recorder: `pnpm fixtures:record <plugin>` saves real responses through the core's HTTP client into `fixtures/<plugin>/`, for adapter tests. Run by hand only, never in CI.
9. **Done when:** a fake source updates on a timer and the ticker redraws with new items, and the last items reappear instantly after a restart with Wi-Fi off.

## Phase 4 — Times and headlines (1 week)

The first two real sources, drawn by the strip renderer we already have. The board look comes next, in phase 5; the data work here doesn't wait for it.

1. **Clocks (#35):** a list of `{label, tz}` entries, formatted with `Intl.DateTimeFormat`; ticks locally every minute, or every second when seconds are on. Default zones: New York, London, Tokyo (spec, Content modules).
2. **Headlines, RSS / Atom (#36):** parsed by `feed-rs` in the Rust core behind `ctx.http.getFeed` (ADR 0014); the default feeds from `docs/data-sources.md` (Google News Top, AP, NPR, BBC, Politico); per-feed source tag; a category per item (top, world, US, politics, business, tech, sports) for the news colors in `docs/design.md`; dedupe near-identical titles; round-robin mix; age filter.
3. **Clicks reach items (#97), then open a headline's link (#39)** with `tauri-plugin-opener`, `http(s)` only.
4. Record error responses as fixtures (#178), so adapters are tested on failures too.
5. **Done when:** clocks and headlines run all day across the top of the screen, survive a restart and show the last items offline.

## Phase 5 — The board: cards, channels and logos (1–2 weeks)

Turns the strip into the board in `docs/design.md`: full color, 32 rows, cards, channels with a side label (ADRs 0017, 0019, 0020). Only the **Cards** look is built here; the other looks are phase 8. Use the `renderer-change` skill; every step adds golden images and stays inside the performance budget.

1. **New display defaults** (Rust config, ADR 0010 / 0015): 32 rows by default and 64 allowed; full RGB; square dots with a `gap` setting (0.22); unlit 0.05; speed 32. Update the spec's config example in the same PR (its test reads it).
2. **Item model for cards** (ADR 0010, non-breaking, optional fields): team logo URL, colors, record and rank; overtime; quote name, logo URL and market cap. (Headline category came with the headlines plugin, #36.) The full list is in `docs/design.md`, "Data the cards need".
3. **Type ladder and color:** the 4×6, 5×7, 6×10 and 9×15 fonts; Big (5×7 doubled vertically, bold) and faux bold; the LED-safe palette (brightest channel at least 200). Evaluate the sign fonts in #120 against these.
4. **Card layout** (#58): a layout function per item kind (never per source) that returns a card's width and draws it, for the 32-row board and the one-line 16-row board: clock and headline cards first, then game and quote cards in phases 6–7.
5. **Channels** (#63): modules play as channels (TIMES, NEWS…), one at a time, with the vertical side label in the channel's color; a channel's cards hold, scroll, stop with the last card at the right edge, hold, then the next channel slides up. The board never runs out into black (ADR 0020). Channel order and on / off in `config.json`.
6. **News pages:** one headline at a time, whole, in the largest font that fits; held 5 s plus 1 s per 40 characters (9 s at most); a 6-step fade; source tag and category color.
7. **Logos** (ADR 0018, `docs/logos.md`): the core fetches logo bytes for the hosts allowed (at most 2 requests a second per host) and caches them 30 days; bytes and dimensions capped before decoding (#126); `ledLogo()` in `packages/core` (trim, area-average, alpha threshold, lift near-black, +15% saturation, 12 colors) with synthetic-image tests; a lettermark placeholder in the item's color until the logo arrives.
8. Snap the window size to whole LEDs while resizing (#98).
9. **Done when:** times and headlines play as channels on a 32-row full-color board with side labels, matching the mockup, and a thin 16-row strip still works; CPU stays inside the budget on a release build.

## Phase 6 — Sports (1–2 weeks)

1. ESPN adapter (#41): one function per endpoint, returning raw JSON; one normalizer that turns an ESPN event into a `game` item, with team logos, colors, records and ranks.
2. Fixtures (#42) from each league (NFL, NCAAF, NBA, NCAAB, NHL, MLB, MLS, Premier League) in each state (pre, in, post), and unit tests of the normalizer against them.
3. Per-sport live details (#43): football down, distance and possession; basketball and hockey period and clock; baseball inning, outs, count and runners; soccer minute.
4. **Matchup cards** (#45) as in `docs/design.md`: the two teams in one frame, away over home; pre-game with ESPN's spread and total from the scoreboard `odds` field (no extra request); live with score, clock and situation; final with the winner marked. And the one-line framed matchup for 16-row boards.
5. One channel per league, followed teams first. Teams are set in `config.json` until the settings window (the picker, #44, moves to phase 9).
6. Adaptive refresh (#46): 15 s when a game in a followed league is live (ADR 0032), slower otherwise, never faster than `docs/data-sources.md` allows.
7. Events (#47): `score_changed` and `game_final`, used by the interruption queue in phase 8.
8. **Done when:** on an NFL Sunday every game shows as a framed matchup in its state with real logos, and each league is its own channel.

## Phase 7 — Stocks and crypto (1 week) · **MVP**

1. Stocks provider interface and the Yahoo Finance v8 chart provider (#49): price, previous close, change and percent from the `meta` block; one request per symbol, spread across the interval. Crypto through the same provider (`BTC-USD`, `ETH-USD`…), so no new source.
2. US market hours (#51): pre-market, open, after-hours, closed; slow polling when closed (crypto never closes).
3. **Stock and crypto cards** (#52): rank box, logo, `$SYMBOL` and market cap, arrow and change, price in Big with the small top-aligned `$`; a flash when the price moves. Crypto: no rank box, coin name, `24H`.
4. Stock and ETF logos from `us-stock-logos`, coins from `nvstly/icons`, with the lettermark fallback.
5. STOCKS and CRYPTO channels; default watchlists from the spec.
6. **Done when:** times, headlines, sports, stocks and crypto run all day as channels, with real logos, from free, no-key sources, set up through `config.json`. **This is the MVP.**

## Phase 8 — More looks, sizes and motion (1–2 weeks)

1. The other three looks (ADR 0020): **Broadcast** (pages flip in place), **Tape** (two bands, scrolling continuously and seamlessly), **Sportsbook board** (#59: static columns updated in place, changed values flash, rotation numbers).
2. Layout by shape: the 64-row tall board, the column (side of the screen) layout, and the look that follows the window's shape by default.
3. Transitions between channels and pages (slide, push, wipe, dissolve, fade) (#60); number roll for scores and prices (#61).
4. Interruption queue (#62): a followed team's score or final, a big move, briefly take over, then the board resumes where it was.
5. Reduce motion (#64); the clean style's theming (#130), logos and icons (#131); text items' icons (#173).
6. WebGL compositor (#128) if full-screen boards miss the budget.
7. **Done when:** the same channels look right in every look, as a strip, a column and a full-screen board, in both styles.

## Phase 9 — Settings window and profiles (1 week)

1. Settings window with the tabs from the spec.
2. Forms built automatically from each plugin's JSON Schema (`@rjsf/core` for React or a small custom renderer).
3. Pickers: teams per league (#44, from the ESPN teams endpoint), symbols, coins, feeds, cities; channel order and on / off by drag.
4. Look, size, colors and speed, with a live preview in the ticker.
5. Profiles: named copies of the config, switched from the tray. Import / export; reset to defaults.
6. **Done when:** someone who has never seen the code can set up their teams, stocks, coins, feeds and cities without editing a file.

## Phase 10 — More sources (ongoing)

Each is one plugin, one issue and one PR, with fixture tests, using the `add-source-plugin` skill. The order is a suggestion; `docs/ideas.md` has the rest.

1. **Weather** (#38): Open-Meteo, with 16×16 sprites (#123); the weather card in `docs/design.md`.
2. **Prediction-market odds:** Kalshi (#53), Polymarket (#54), team aliases and the matcher (#55), win probabilities on matchup cards and an odds channel (#56).
3. **Hacker News** (#37).
4. Alternate stock providers with keys (#50, #158), and moving to the next provider after 3 failures (#145).
5. From `docs/ideas.md`: portfolios (with the privacy mode), fantasy matchups (Sleeper), transit departures (NYC subway; DC Metro with a key), flight overhead, rocket launches.
6. **Done when:** never; each source is done when its own issue is.

## Phase 11 — Plugin SDK and third-party plugins (1–2 weeks)

1. Publish `@openticker/plugin-sdk` with types, `defineSource()`, item builders and a local test runner that prints items in the terminal.
2. Load plugins from `~/.openticker/plugins`: read `plugin.json`, show its permissions, ask the user to enable it.
3. Run plugin code in a sandbox: the Web Worker boundary from ADR 0014, hardened: one worker per plugin, no DOM, network only through `ctx.http` for the hosts in its `plugin.json`.
4. Hot-reload plugins on file change.
5. Generic JSON plugin: URL + JSONPath field mapping, no code.
6. Docs: "Write your first plugin in 10 minutes" with a worked example (for example an F1 next-race countdown).
7. **Done when:** an outside developer can add a new source without touching the core repo.

## Phase 12 — Packaging and release (1 week)

1. macOS: Apple Developer ID signing and notarization, universal binary (Apple silicon + Intel), DMG.
2. Windows: MSI / NSIS installer, code signing certificate (or warn users about SmartScreen at first).
3. GitHub Actions release workflow with `tauri-action` building both platforms on a tag.
4. Auto-update with `tauri-plugin-updater` against GitHub Releases.
5. Landing page with a GIF of each look, a plugin list and install instructions.
6. **Done when:** a stranger can download, install and run it on Mac or Windows without warnings, and gets updates automatically.
