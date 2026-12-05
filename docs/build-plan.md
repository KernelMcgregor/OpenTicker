# Build plan

Build in thin, working phases. Each phase ends with something you can run, a green test suite and a merged PR. Don't start a phase until the previous one meets its **Done when**. Each phase is one GitHub milestone, and each numbered step under it is one issue (see `scripts/seed-issues.json`), so one step is roughly one PR.

The MVP is phase 4: a ticker you can leave across the top of your screen all day, showing clocks, weather and headlines in the LED style. How we get there, and the open decisions on the way: [mvp-plan.md](mvp-plan.md).

**Status (2026-12-05):** Phases 0–3 are done. Current phase: **Phase 4**.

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
   2. Start with open fonts: the X11 misc-fixed sizes (4×6, 5×7, 6×10, public domain), [trip5/Matrix-Fonts](https://github.com/trip5/Matrix-Fonts) for 8-row signs, and an OFL 5×8 dot-matrix font. Check each license before bundling.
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

## Phase 4 — First real modules (1 week)

1. **Clocks:** a list of `{label, tz}` entries, formatted with `Intl.DateTimeFormat`; ticks locally every second.
2. **Headlines (RSS / Atom):** parsed by `feed-rs` in the Rust core behind `ctx.http.getFeed` (ADR 0014); the default feeds from `docs/data-sources.md` (Google News Top, AP, NPR, BBC, Politico); per-feed source tag and color; dedupe near-identical titles; round-robin mix; age filter.
3. **Hacker News:** an optional feed via the official API: top story ids, then the first 25 items in parallel.
4. **Weather:** look up a city with Open-Meteo geocoding once, store lat / lon, then fetch current and daily forecast; map weather codes to pixel icons.
5. Click handling: clicking a headline opens its URL with `tauri-plugin-opener`.
6. **Done when:** you can leave a ticker across the top of your screen all day showing clocks, weather and headlines. This is the first version worth using.

## Phase 5 — Sports (1–2 weeks)

1. ESPN adapter: one function per endpoint, returning raw JSON; one normalizer that turns an ESPN event into a `game` item.
2. Save real responses from each league, in each state (pre, in, post), as test fixtures; unit-test the normalizer against them.
3. Per-sport live details: football situation, basketball / hockey period and clock, baseball inning, outs, count and runners, soccer minute.
4. Team picker in settings: load teams per league from the ESPN teams endpoint; store team ids.
5. Game cards (upcoming, live, final) for the 32-row board and the compact 16-row board, exactly as in `docs/design.md` Cards, each in LED and clean styles.
6. Adaptive refresh: 15 s when any followed game is live, slower otherwise.
7. Events: emit `score_changed` and `game_final` so the display can play an interruption.
8. Logos (ADR 0015, `docs/logos.md`): the `ledLogo()` pipeline in `packages/core` with synthetic-image tests, the on-disk logo cache in the core, ESPN `team.logo` / colors / record / rank added to the item model, team-color placeholders, and the playground logo page.
9. **Done when:** on an NFL Sunday the strip shows every game with live down and distance, and your team's touchdowns trigger a banner.

## Phase 6 — Stocks and odds (1–2 weeks)

1. Stocks provider interface, then the Yahoo Finance v8 chart provider: price, previous close, change and percent change from the `meta` block; one request per symbol, spread across the interval.
2. Finnhub and Alpha Vantage as alternate providers, with key entry in settings saved to the keychain.
3. Market-hours logic for the US exchange calendar, so polling slows outside trading hours.
4. Stock cards as in `docs/design.md` (rank box, logo, `$SYMBOL` + market cap, change, big price) with a flash when the price moves; stock and crypto logos from `us-stock-logos` / `nvstly/icons` with the lettermark fallback (`docs/logos.md`).
5. Kalshi provider: daily series discovery for sports, `/markets` polling per series, midpoint probability.
6. Polymarket provider: Gamma `/sports` + `/events` discovery, CLOB WebSocket for live prices.
7. Team alias tables and the market-to-game matcher; unit-test it on a full week of games per league.
8. Show probabilities (or American odds) on game cards next to ESPN's sportsbook line, and as an optional standalone "Odds" ticker.
9. **Done when:** a watchlist and an odds ticker run a full NFL Sunday without errors, and switching a module's provider in settings takes effect within one refresh.

## Phase 7 — Display modes and animation polish (1–2 weeks)

1. Layout engine: one function that takes items, window size and mode and returns positioned cards for the standard (32-row), compact (16-row) and later tall (64-row) boards, in strip, column and board shapes. Match `docs/design-refs/board-mockup.html`.
2. Static board: grid cells that update in place; flash changed values.
3. Paged cards: a dwell timer and transitions (slide, push, wipe, pixel-dissolve, flip-dot, typewriter).
4. Number roll for scores and prices.
5. Interruption queue: priority events take over for N seconds, then the ticker resumes where it left off.
6. Grouping: module separators ("NFL", "MARKETS") and an order set in settings.
7. Reduce-motion support.
8. **Done when:** the same content looks right as a strip, a side column and a full-screen board, in both styles.

## Phase 8 — Settings window and profiles (1 week)

1. Settings window with the six tabs from the spec.
2. Forms built automatically from each plugin's JSON Schema (`@rjsf/core` for React or a small custom renderer).
3. Drag-to-reorder modules; live preview into the ticker.
4. Profiles: named copies of the config, switched from the tray.
5. Import / export config; reset to defaults.
6. **Done when:** someone who has never seen the code can set up their teams, stocks, feeds and cities without editing a file.

## Phase 9 — Plugin SDK and third-party plugins (1–2 weeks)

1. Publish `@openticker/plugin-sdk` with types, `defineSource()`, item builders and a local test runner that prints items in the terminal.
2. Load plugins from `~/.openticker/plugins`: read `plugin.json`, show its permissions, ask the user to enable it.
3. Run plugin code in a sandbox: the Web Worker boundary from ADR 0014, hardened: one worker per plugin, no DOM, network only through `ctx.http` for the hosts in its `plugin.json`.
4. Hot-reload plugins on file change.
5. Generic JSON plugin: URL + JSONPath field mapping, no code.
6. Docs: "Write your first plugin in 10 minutes" with a worked example (for example an F1 next-race countdown).
7. **Done when:** an outside developer can add a new source without touching the core repo.

## Phase 10 — Packaging and release (1 week)

1. macOS: Apple Developer ID signing and notarization, universal binary (Apple silicon + Intel), DMG.
2. Windows: MSI / NSIS installer, code signing certificate (or warn users about SmartScreen at first).
3. GitHub Actions release workflow with `tauri-action` building both platforms on a tag.
4. Auto-update with `tauri-plugin-updater` against GitHub Releases.
5. Landing page with a GIF of each layout, a plugin list and install instructions.
6. **Done when:** a stranger can download, install and run it on Mac or Windows without warnings, and gets updates automatically.

## First weekend, concretely

- [ ] Scaffold Tauri v2 + Vite + TypeScript
- [ ] Make the window frameless, transparent, always on top and draggable
- [ ] Parse one BDF font and draw "HELLO WORLD" into an LED framebuffer
- [ ] Render the framebuffer as amber dots and scroll it
- [ ] Replace the text with live clocks for New York, Rome and Tokyo
