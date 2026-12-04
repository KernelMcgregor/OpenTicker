# Open Ticker

**The sportsbook board and the stock-exchange crawl, on your desktop, for anything.**

An open-source desktop app for Mac and Windows. Size the window into a strip across the top of your screen, a column down the side, a square, or the whole screen, and it shows a live LED-style ticker of:

- **Sports:** last night's scores, today's games, live games with clock, period, down and distance, innings and outs.
- **Odds:** win probabilities from Kalshi and Polymarket, plus a sportsbook line from ESPN.
- **Markets:** stocks, indexes and crypto.
- **Headlines:** Google News, AP, NPR, BBC, Politico and any RSS feed or topic you follow.
- **Weather** and **world clocks**.

Every source is a plugin, and every default source is free with no API key. Don't like a source? Pick another provider in Settings, or write your own in one small folder.

> Status: pre-alpha. Nothing is built yet; this repo holds the spec, the build plan and the framework for building it with AI coding agents. The build order is in `docs/build-plan.md`.

## Docs

| Doc | What's in it |
| --- | --- |
| [Spec](docs/spec.md) | What the app does: window, display modes, LED and clean styles, modules, settings, plugins, architecture, risks |
| [Data sources](docs/data-sources.md) | The default source for each module, alternates, Kalshi / Polymarket odds, headlines, refresh policy |
| [Build plan](docs/build-plan.md) | The order to build it in, phase by phase, each with "done when" |
| [Design](docs/design.md) | The LED look, color meaning, motion, layouts by shape |
| [Monorepo and skills](docs/monorepo.md) | Repo layout, tooling, rules and skills for AI coding agents |
| [Prior art](docs/prior-art.md) | Open-source projects to learn from |
| [ADRs](docs/adr/) | Decisions already made, and why |

## Repo layout

```
apps/desktop/    the Tauri app: Rust core (src-tauri), ticker window, settings window
packages/        core (item types, layout, renderers), plugin-sdk
plugins/         built-in sources: scores, odds, stocks, weather, headlines, clocks
fixtures/        saved real API responses the tests run on
assets/          bitmap fonts and pixel sprites (open licenses only)
docs/            spec, data sources, build plan, design, ADRs
scripts/         GitHub bootstrap (labels, milestones, issues)
.claude/         project skills and sub-agents for AI coding agents
```

## Start building with Claude Code

1. Put this folder on your computer and make it a GitHub repo:

   ```bash
   cd open-ticker
   git init && git add . && git commit -m "chore: project framework"
   gh repo create KernelMcgregor/OpenTicker --public --source . --push
   ```

2. Set up the GitHub side (once):
   - Run `scripts/bootstrap-github.sh`. It creates the labels, one milestone per phase, an epic per phase and one issue per build step.
   - Create a GitHub Projects board named **Open Ticker** with columns Backlog, Todo, In Progress, In Review, Done, and add the repo's issues to it.
   - Add repository secrets: `PROJECT_TOKEN` (a classic token with `repo` and `project` scopes, so the board moves by itself) and `CLAUDE_CODE_OAUTH_TOKEN` (for Claude's PR reviews; get it with `claude setup-token`).

3. Open Claude Code in the folder and start Phase 0:

   ```bash
   claude
   > Work on the first open issue in milestone "Phase 0 · Project setup".
   ```

   Claude reads `CLAUDE.md`, follows the `work-an-issue` skill, plans, waits for your approval, builds, runs `spec-reviewer` and opens a PR. You review and merge. Repeat, phase by phase.

You need [Node 22+](https://nodejs.org), [pnpm](https://pnpm.io/installation), [Rust](https://rustup.rs) and, on Mac, the Xcode command-line tools (`xcode-select --install`). See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

## Licence

MIT. See [LICENSE](LICENSE).
