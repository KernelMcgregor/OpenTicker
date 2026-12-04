# 10. The item model and config schema are defined once, in Rust

Date: 2026-12-04

## Status
Accepted

## Context
The Rust core and the TypeScript renderer, settings UI and plugins all handle items and config. Two hand-written copies would drift.

## Decision
`TickerItem`, the config and the plugin manifest are defined in Rust with `serde`; TypeScript types are generated with `ts-rs` into `packages/core/src/generated/` (never edited by hand). JSON Schemas for the config and `plugin.json` are generated from the same types.

## Consequences
- Contract changes happen in one place and regenerate everything; CI fails if generated files are stale.
- A breaking change to the item model bumps the plugin API version.
