# apps/desktop

The Tauri v2 app (ADR 0002), scaffolded with `create-tauri-app` (react-ts). Run it with `pnpm tauri dev` from the repo root.

Vite serves one page per window from `src/` (`ticker/index.html`, `settings/index.html`); the window URLs in `src-tauri/tauri.conf.json` point at them. The icons in `src-tauri/icons/` are Tauri's placeholders.

Planned layout:

```
apps/desktop/
├── src-tauri/          # Rust core
│   └── src/
│       ├── lib.rs      # app setup: accessory policy, tray, windows, plugins (main.rs only calls run())
│       ├── window/     # ticker window: presets, toggles, snapping (tauri-window skill)
│       ├── model/      # TickerItem, config, plugin manifest: the contracts, ts-rs exports (ADR 0010)
│       ├── net/        # HTTP client, per-host budgets, ETag, backoff (ADR 0005)
│       ├── cache/      # SQLite cache: responses, items, logo downloads
│       ├── logos/      # logo fetching: URL checks, 30-day cache, 2 a second per host behind data (#188)
│       ├── scheduler/  # adaptive refresh per source, refresh-speed setting
│       ├── secrets/    # OS keychain (ADR 0008)
│       ├── config/     # config.json load, validate, watch
│       └── plugins/    # plugin bridge: built-in registry, ctx.http checked per plugin (ADR 0014)
└── src/
    ├── ticker/         # the ticker window: subscribes to items:updated, runs packages/core's renderer,
    │                   # turns logos from the core into LED art (logo-store.ts)
    └── settings/       # the settings window (React; ui-screen skill)
```

Owns: native windows, tray, hotkeys, autostart, all network I/O, caching, scheduling, keys, config, loading plugins.

Must not: contain source-specific logic (that's `plugins/`), draw ticker content itself (that's `packages/core`), or expose a stored key to the webview.
