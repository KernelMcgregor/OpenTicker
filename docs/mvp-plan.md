# MVP plan

How we get from an empty repo to the first version worth using. The phases and their steps are in [build-plan.md](build-plan.md); this file is the route through them and the decisions on the way. Keep it short and current: update it when a phase finishes or a decision is made.

## What the MVP is

A full-color LED board you can leave on your screen all day: a frameless, transparent, always-on-top window, 32 LEDs tall, playing five channels of cards, the look in [design.md](design.md) and [design-refs/board-mockup.html](design-refs/board-mockup.html):

| Channel | Shows | Source (free, no key) |
| --- | --- | --- |
| TIMES | World clocks | Built in |
| NEWS | Headlines, one at a time, whole, then faded | Google News and outlet RSS feeds |
| NFL, NCAAF, NBA, NCAAB, NHL, MLB… | Framed matchups in every state: pre-game with ESPN's spread and total, live with situation, final | ESPN scoreboard |
| STOCKS | Logo, symbol, market cap, change, price | Yahoo Finance v8 chart |
| CRYPTO | Logo, symbol, coin name, 24 h change, price | Yahoo Finance v8 chart (`BTC-USD`…) |

Real team, stock and coin logos, fetched at runtime and turned into LED art. Clicking a headline opens it. It survives restarts and keeps showing the last items when offline. Setup is by editing `config.json`.

**Not in the MVP:** weather, prediction-market odds (Kalshi, Polymarket), Hacker News, the Broadcast, Tape and Sportsbook looks, the 64-row board, the settings window, profiles, third-party plugins, signed installers, and every idea in [ideas.md](ideas.md) (portfolios, fantasy, transit, flights…).

## The route

| Part | Phase | Done when |
| --- | --- | --- |
| 1–4 | 0–3 · Setup, window, renderer, data core | Done |
| 5 | 4 · Times and headlines | Clocks and headlines run all day as a strip |
| 6 | 5 · The board: cards, channels, logos | Times and headlines play as channels on the 32-row full-color board |
| 7 | 6 · Sports | Every game is a framed matchup with real logos; one channel per league |
| 8 | 7 · Stocks and crypto | All five channels run all day. **MVP.** |

Phase 4 comes before the board because its data work doesn't need it, and it's already the current phase. Phases run in order, and each phase's steps run in order.

## GitHub milestones

Re-sorted on 2026-12-05 to match the build plan: one milestone and one epic per phase.

| Phase | Epic |
| --- | --- |
| 4 · Times and headlines | #34 |
| 5 · The board: cards, channels and logos | #183 |
| 6 · Sports | #40 |
| 7 · Stocks and crypto (MVP) | #48 |
| 8 · More looks, sizes and motion | #57 |
| 9 · Settings window and profiles | #65 |
| 10 · More sources | #184 |
| 11 · Plugin SDK and third-party plugins | #71 |
| 12 · Packaging and release | #78 |

## Open decisions

None right now.

Decided:

| Decision | Outcome | Issue |
| --- | --- | --- |
| Where built-in plugins run before the sandbox, and how `ctx.http` reaches the Rust core | A Web Worker, with HTTP (and RSS parsing with `feed-rs`) in Rust: [ADR 0014](adr/0014-plugin-host-web-worker.md) | #85 |
| Re-sort the GitHub milestones and issues to the new phases | Done on 2026-12-05 | — |
| The MVP's scope | Times, headlines, sports (ESPN's line only), stocks and crypto on the card board; weather and prediction-market odds after it: [ADR 0021](adr/0021-mvp-is-the-card-board.md) | — |
| The look | A full-color, 32-row board of cards, played as channels with a side label, in four looks (Cards first): ADRs [0017](adr/0017-full-color-card-board.md)–[0020](adr/0020-looks-and-matchups.md) | — |

## Living with the MVP

- **Configuration:** the settings window comes in Phase 9. Until then, the MVP is set up by editing `config.json` in the app config folder; the app re-reads it live. The built-in defaults should be good enough that most people never open it.
- **Installing it for yourself:** on Mac, `pnpm tauri build --bundles app,dmg`, then drag the app into Applications; it's unsigned until Phase 12, so if macOS blocks it, use System Settings → Privacy & Security → Open Anyway. Windows builds are untested until Phase 12.
