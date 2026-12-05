# MVP plan

How we get from an empty repo to the first version worth using. The phases and their steps are in [build-plan.md](build-plan.md); this file is the route through them and the decisions on the way. Keep it short and current: update it when a phase finishes or a decision is made.

## What the MVP is

A ticker you can leave across the top of your screen all day: a frameless, transparent, always-on-top strip, drawn as an amber LED board, showing world clocks, weather and headlines from free, no-key sources. Clicking a headline opens it. It survives restarts and keeps showing the last items when offline.

Not in the MVP: sports, stocks, odds, board and paged layouts, the settings window, profiles, third-party plugins, signed installers.

## The five parts

Each part is one build-plan phase, one GitHub milestone and one epic. Each step in it is one issue and one PR. Issue numbers refer to `KernelMcgregor/OpenTicker`; a fresh bootstrap elsewhere numbers them differently.

| Part | Phase | Epic | Done when |
| --- | --- | --- | --- |
| 1 | 0 · Project setup | #1 | `pnpm tauri dev` opens a window; `pnpm test` and `cargo test` pass; CI is green |
| 2 | 1 · Window shell | #7 | A transparent, frameless window drags, resizes, snaps to any edge and survives a restart |
| 3 | 2 · LED renderer | #16 | Fake items scroll as an amber LED strip and as a clean strip, from 24 px tall to full screen |
| 4 | 3 · Data core | #25 | A fake source updates on a timer and the ticker redraws; after a restart with Wi-Fi off the last items reappear |
| 5 | 4 · First real modules | #34 | Clocks, weather and headlines run all day across the top of the screen. **MVP.** |

## Route

- Phases run in order, and each phase's steps run in order (the issues are chained with blocked-by links).
- Phases 1 (Rust window) and 2 (TS renderer, built in a browser playground) are mostly independent, though Phase 2's item model is Rust code next to the window shell, and its full-size checks need the real window. If we want speed later they can run in parallel worktrees, but that needs a change to the build plan's "one phase at a time" rule first.
- Phase 2 starts with the item model (#26), defined in Rust and generated to TypeScript, because the renderer needs `TickerItem` to draw anything. It used to be the first step of Phase 3.

## Open decisions

None right now. Decided:

| Decision | Outcome | Issue |
| --- | --- | --- |
| Where built-in plugins run before the Phase 9 sandbox, and how `ctx.http` reaches the Rust core | A Web Worker, with HTTP (and RSS parsing with `feed-rs`) in Rust: [ADR 0014](adr/0014-plugin-host-web-worker.md) | #85 |

## Living with the MVP

- **Configuration:** the settings window comes in Phase 8. Until then, the MVP is set up by editing `config.json` in the app config folder; Phase 3 makes the app re-read it live. The built-in defaults should be good enough that most people never open it.
- **Installing it for yourself:** on Mac, `pnpm tauri build --bundles app,dmg`, then drag the app into Applications; it's unsigned until Phase 10, so if macOS blocks it, use System Settings → Privacy & Security → Open Anyway. Windows builds are untested until Phase 10.
