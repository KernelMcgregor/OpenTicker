# 4. Plugins return items; the renderer never knows the source

Date: 2026-12-04

## Status
Accepted

## Context
Users want endless sources (scores, odds, stocks, news, weather, clocks, anything else), and unofficial APIs break. Source-specific code scattered through the app would make both painful.

## Decision
Every content source is a plugin implementing `defineSource()` from `packages/plugin-sdk`, returning `TickerItem`s. Each module (scores, lines, odds, stocks, weather, headlines, clocks) has a provider slot with a default, alternates and a fallback chain. Built-in plugins use exactly the public plugin API. Unknown item kinds render as `text`.

## Consequences
- Adding or swapping a source touches one folder under `plugins/`, never `packages/core` or the renderer.
- An upstream API change breaks one adapter, covered by fixture tests.
- The item model is a public contract: changes are versioned (ADR 0010).
