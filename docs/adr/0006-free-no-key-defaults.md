# 6. Free, no-key default sources

Date: 2026-12-04

## Status
Accepted

## Context
The owner wants the app to work out of the box for free, with no paid sources. Keyed free tiers (Finnhub, Odds API) add setup friction and per-user limits.

## Decision
Every default provider is free and needs no key or account: ESPN (scores, one sportsbook line), Kalshi and Polymarket (odds), Yahoo Finance chart endpoint (stocks), Open-Meteo and NWS (weather), Google News and outlet RSS feeds plus Hacker News (headlines), local clocks. Keyed providers (Finnhub, Alpha Vantage, Guardian) are optional alternates. No paid source ships as a default.

## Consequences
- Several defaults are unofficial and may break: each has fixtures and a fallback provider.
- Terms are personal / non-commercial for some sources (Yahoo, Open-Meteo); revisit if the project ever charges money.
- Keys, when used, live in the OS keychain (ADR 0008).
