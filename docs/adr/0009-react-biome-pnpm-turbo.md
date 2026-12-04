# 9. React for settings; pnpm, Turborepo and Biome for the TypeScript side

Date: 2026-12-04

## Status
Accepted

## Context
The settings window is a form-heavy UI; the ticker is a canvas. The owner's other project (Open Newsroom) uses pnpm + Turborepo + Biome, and its agent skills assume them.

## Decision
The settings window uses React (forms generated from plugin JSON Schemas). The ticker renderer uses no framework. The TypeScript workspace uses pnpm + Turborepo; lint and format with Biome; tests with Vitest.

## Consequences
- Same tooling and agent habits as Open Newsroom.
- Revisit React only before Phase 8 starts, with a new ADR.
