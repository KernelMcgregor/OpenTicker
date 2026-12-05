# 21. The MVP is times, headlines, sports, stocks and crypto on the card board

Date: 2026-12-05

## Status
Accepted (replaces the MVP in the old build plan: clocks, weather and headlines as an amber strip)

## Context
Phases 0–3 are done. The old plan made phase 4 (clocks, weather, headlines) the MVP and put sports, stocks and the board look after it. The owner's target look is now the full-color card board with channels (ADRs 0017–0020), and the version worth using is the one that shows games, markets and news together in that look. Weather is nice to have; a ticker without scores or prices isn't the product.

## Decision
- The MVP is five channels: **times, headlines, sports, stocks and crypto**, on a 32-row full-color board in the **Cards** look, with real logos, set up through `config.json`.
- Sports in the MVP carry only ESPN's own line (spread and total from the scoreboard response). Kalshi and Polymarket win probabilities come after.
- Crypto comes from the stocks provider (Yahoo, `BTC-USD`), so the MVP adds no source beyond ESPN, Yahoo and the RSS feeds.
- After the MVP, in order: the other three looks and sizes, the settings window, more sources (weather, prediction-market odds, Hacker News, the ideas backlog), the plugin SDK, packaging.
- The build plan is re-numbered: phases 4–12 (`docs/build-plan.md`); `docs/mvp-plan.md` maps the existing issues to the new phases.

## Consequences
- Weather (#38, #123) and Hacker News (#37) leave the current phase; the old odds phase splits into stocks and crypto (MVP) and prediction markets (phase 10).
- A new phase 5 builds the board, channels and logo pipeline before sports and stocks, because both depend on cards and logos.
- The GitHub milestones must be renamed and the issues moved to match; until they are, the build plan wins.
- The defaults stay free and no-key (ADR 0006): ESPN, Yahoo and RSS need no key.
