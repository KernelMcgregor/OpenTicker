# CLAUDE.md

Rules for AI coding agents working in this repo. Read this file in full at the start of every session.

## What this project is

An open-source desktop app for Mac and Windows: a resizable, always-on-top window that shows a live, LED-style ticker of sports scores, odds, stocks, headlines, weather and world clocks. Every content source is a plugin, so anyone can add one by writing one small folder.

Pitch: "The sportsbook board and the stock-exchange crawl, on your desktop, for anything." The LED look and the "add any source" promise come first.

## Read before you plan

- `docs/spec.md`: product spec. The source of truth for behaviour.
- `docs/data-sources.md`: which source fills each module, alternates, odds, headlines, refresh policy.
- `docs/build-plan.md`: the order we build in. Work on the current phase only.
- `docs/monorepo.md`: repo layout, tooling, skills.
- `docs/design.md`: the look. Required reading for any renderer, ticker or settings work.
- `docs/adr/`: decisions already made. Don't re-open them without a new ADR.
- The `README.md` of every package or plugin you touch.

If a request conflicts with the spec, stop and ask. If a decision changes the spec, update `docs/spec.md` (or `docs/data-sources.md`) in the same change and add an ADR in `docs/adr/`.

## Stack

- Tauri v2 app in `apps/desktop` (ADR 0002): Rust core in `src-tauri`, ticker window (`src/ticker`, plain TS + Canvas) and settings window (`src/settings`, React).
- TypeScript packages (`packages/core`, `packages/plugin-sdk`) and built-in plugins (`plugins/*`), managed with pnpm + Turborepo, linted with Biome, tested with Vitest (ADR 0009).
- Contracts (`TickerItem`, config, `plugin.json`) are defined once in Rust and generated to TypeScript with `ts-rs` (ADR 0010). Never hand-edit generated files.
- The Rust core does all network I/O, caching (SQLite) and scheduling (ADR 0005). Secrets live only in the OS keychain (ADR 0008).

## How to work

1. **Plan first.** Write a short plan (files to touch, tests to add, risks) and get approval before writing code.
2. **Tests first** for core logic and source adapters. Never call a task done with failing tests, skipped checks or TODOs left in its path.
3. **Small changes.** One concern per PR, reviewable in about five minutes.
4. **Verify before claiming.** Run lint, types and tests (TS and Rust), and show the output. For renderer and UI work, take screenshots.
5. **No new dependencies** (npm or crates) without saying why in the PR description.
6. **Branch and PR.** `git pull origin main` first, work on a short-lived branch, open a PR into `main`. Never push to `main` directly. Every branch you push gets a PR, and is cleaned up when that PR closes.
7. **Review before opening the PR.** Run the `spec-reviewer` agent on the diff. Resolve blockers first; CI and the Claude review on the PR come after.
8. **Check both platforms** for anything native (windows, tray, transparency, paths, keychain): CI runs macOS and Windows; say in the PR what you could and couldn't test by hand.

## Issues

Work is tracked in GitHub issues, grouped by milestone (one per build phase). There is no project board: the issue list, its labels and the linked PRs show where everything stands. `scripts/bootstrap-github.sh` creates the labels, milestones and first issues.

Keep an issue's state honest with these steps. Never skip one.

| When you | Do this |
| --- | --- |
| Start an issue | Add `status: agent working` and comment your plan |
| Open the PR (not a draft) | Say `Closes #N` in it, then remove `status: agent working` |
| Stop or get blocked | Comment why, then remove `status: agent working` |
| Close a PR without merging | Comment on the issue why |

Merging the PR into `main` closes the issue.

Only `Closes`, `Fixes` or `Resolves` followed by `#N` link a PR to an issue. Write one per issue (`Closes #12, closes #13`). `Part of #N` links nothing; use it only for an epic or an issue the PR doesn't finish.

### Labels and milestones

| Label | Means |
| --- | --- |
| `area: …` (below) | Which part of the product. Every issue gets at least one. |
| `epic` | A parent issue (one per phase); its sub-issues are the PRs. Never work on an epic directly. |
| `status: agent working` | An agent is on this issue now. Add it when you start; remove it when your PR opens or you stop. |
| `needs owner` | A decision or action only the owner can take. Add it with a comment asking the question; never remove it yourself. |
| `bug`, `enhancement`, `documentation` | The kind of work. One per issue. |

| Area label | Covers |
| --- | --- |
| `area: window & tray` | The Tauri shell: windows, transparency, snapping, tray, hotkeys, autostart |
| `area: renderer` | Layout engine, LED and clean renderers, fonts, sprites, animations |
| `area: data core` | Rust scheduler, HTTP, rate limits, cache, keychain, config, plugin host |
| `area: sources` | Built-in plugins and providers: scores, odds, stocks, weather, headlines, clocks |
| `area: settings` | The settings window, profiles, import / export |
| `area: plugin sdk` | `packages/plugin-sdk`, third-party plugin loading and sandbox, docs for authors |
| `area: release` | Packaging, signing, notarization, auto-update, CI release workflow |
| `area: project` | README, docs, licence, repo tooling, landing page |

**Milestones** are the build phases (`Phase 0 · Project setup` … `Phase 10 · Packaging and release`). Every issue gets exactly one. If a milestone and `docs/build-plan.md` disagree, the build plan wins; say so in your plan.

### Before you plan

- Find the issue for the task (the `work-an-issue` skill has the commands). Read it, its parent epic, its sub-issues, what blocks it and the docs it cites. Name the issues in your plan.
- Don't start an issue that is blocked by an open issue, or labelled `needs owner`: say so and stop.
- If no issue exists for the task, propose one in your plan and file it once the plan is approved.

### Report on the issue as you go

Follow the `work-an-issue` skill. The issue's comments are the owner's record of what happened, so write them for a person who wasn't watching: plan when you start, decisions when the plan changes, an implementation report when you open the PR, and what's left if you stop.

### Record everything you find

Open an issue for any outstanding work, out-of-scope bug, follow-up, review finding you didn't fix, or deferred decision. Never leave it only in a PR description, a code comment or a TODO: one finding, one issue, with an area label, a kind label, a milestone, and "Found while working on #N (PR #P)".

## Hard rules (the product's guarantees)

- **The renderer never knows a source.** Plugins return `TickerItem`s; the renderer, layout engine and settings UI never import or special-case a plugin. Anything source-specific lives in `plugins/` (ADR 0004).
- **Only the Rust core touches the network.** Plugins use `ctx.http`, reach only the hosts declared in their `plugin.json`, and never get file or shell access (ADR 0005).
- **Respect every source.** Never poll faster than the refresh policy's minimum for a source (`docs/data-sources.md`); always send a `User-Agent`; back off on 429 / 5xx. No scraping of pages when an API or feed exists.
- **Free, no-key defaults.** No default provider may need a key, an account or payment (ADR 0006). Never commit an API key; keys live only in the OS keychain, never in config, logs, plugin code or the webview (ADR 0008).
- **Read-only.** The app never places bets or trades, never links to sportsbooks, never posts anywhere (ADR 0007).
- **Data from sources is untrusted.** Render it as text only (never as HTML), open only `http(s)` URLs, cap lengths, and never let it change config or behaviour.
- **Every source adapter has fixture tests** against saved real responses in `fixtures/`. CI never calls a live API.
- **Pixel-exact LED rendering.** LED style draws on whole LEDs only (ADR 0003). Renderer changes need golden-image snapshots and must stay within the performance budget: under 2% of total CPU (all cores; the app's processes together, including WebKit's) while scrolling a strip, 60 fps at full screen on an M1 / mid-range Windows laptop. Measure on a release build in the real window (`top` / Activity Monitor), not only in headless Chromium.
- **Licensed assets only.** Bundle only public-domain or OFL fonts (license file next to each). Team logos are fetched at runtime, never committed.
- **Contracts change in one place.** Edit the Rust model, regenerate the TS types; a breaking item-model change bumps the plugin API version (ADR 0010).

## Commands

Needs Node 22+, pnpm (the version in `package.json`'s `packageManager`), and Rust stable via rustup (`rust-toolchain.toml` adds rustfmt and clippy).

```bash
pnpm install                      # install the TS workspace
pnpm tauri dev                    # run the app with hot reload (root script; runs in apps/desktop)
pnpm lint                         # Biome check: lint + format, no writes
pnpm format                       # Biome, formats only (lint fixes: pnpm exec biome check --write .)
pnpm typecheck                    # tsc in every package (Turborepo)
pnpm test                         # Vitest in every package (Turborepo)
pnpm --filter @openticker/core test   # one package only
pnpm playground                   # renderer playground: every style × size, scrolling (perf: /perf.html)
pnpm --filter @openticker/core test:browser   # renderer golden PNGs in headless Chromium (-u to update)
pnpm --dir apps/desktop build     # needed once on a fresh clone before cargo: Tauri checks apps/desktop/dist exists
cargo fmt --all -- --check        # Rust format check
cargo clippy --all-targets -- -D warnings
cargo test                        # Rust tests
pnpm gen:types                    # regenerate TS types from the Rust model (ts-rs; cargo test also does it)
pnpm tauri build --bundles app,dmg   # a local Mac build, unsigned (first checked in #15; Phase 10 adds signing)
```

Not built yet; each arrives with the issue in brackets:

```bash
pnpm fixtures:record <plugin>     # save fresh real responses into fixtures/ (by hand, never in CI) (#33)
```

CI (`.github/workflows/ci.yml`) runs TS lint, types and tests on Ubuntu, renderer goldens on macOS, and Rust fmt, clippy and tests on macOS and Windows, each job only when a change can affect it. First time running goldens locally: `pnpm --filter @openticker/core exec playwright install chromium`.

## Conventions

- Conventional commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
- TS: Biome, strict `tsconfig`. Rust: rustfmt + clippy with warnings as errors.
- Every package and plugin has a short `README.md` saying what it owns and what it must not do.
- File names: kebab-case for TS, snake_case for Rust.
