# 7. Odds from prediction markets, never from paid odds APIs

Date: 2026-12-04

## Status
Accepted

## Context
Multi-book sportsbook odds APIs are paid or tightly capped. Kalshi and Polymarket publish read-only market data with no key, and ESPN's scoreboard carries one sportsbook's line.

## Decision
Win probabilities come from Kalshi (default) or Polymarket (alternate), matched to games by league, teams and date. The sportsbook line shown is ESPN's single provider. Display is a percentage by default, American odds optionally, always tagged with its source. The app is read-only: it never places, links to or encourages bets or trades.

## Consequences
- No cost and no keys; probabilities update live during games (Polymarket WebSocket).
- Matching markets to games needs alias tables per league and its own tests.
- Spread / total markets are shown as the line priced closest to 50%.
