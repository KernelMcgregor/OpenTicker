# apps/desktop

The Tauri v2 app (ADR 0002). Empty until Phase 0 runs `pnpm create tauri-app@latest` here.

Planned layout:

```
apps/desktop/
├── src-tauri/          # Rust core
│   └── src/
│       ├── main.rs     # app setup: accessory policy, tray, windows, plugins
│       ├── window/     # ticker window: presets, toggles, snapping (tauri-window skill)
│       ├── model/      # TickerItem, config, plugin manifest: the contracts, ts-rs exports (ADR 0010)
│       ├── net/        # HTTP client, per-host budgets, ETag, backoff (ADR 0005)
│       ├── cache/      # SQLite response cache
│       ├── scheduler/  # adaptive refresh per source, refresh-speed setting
│       ├── secrets/    # OS keychain (ADR 0008)
│       ├── config/     # config.json load, validate, watch
│       └── plugins/    # plugin host: loads plugins, gives them ctx.http / ctx.secrets
└── src/
    ├── ticker/         # the ticker window: subscribes to items:updated, runs packages/core's renderer
    └── settings/       # the settings window (React; ui-screen skill)
```

Owns: native windows, tray, hotkeys, autostart, all network I/O, caching, scheduling, keys, config, loading plugins.

Must not: contain source-specific logic (that's `plugins/`), draw ticker content itself (that's `packages/core`), or expose a stored key to the webview.
