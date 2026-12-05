---
name: add-source-plugin
description: Use when adding a new content source or provider under plugins/ (scores, odds, stocks, weather, headlines, clocks or anything new), or adding a provider to an existing module.
---

# Add a source plugin

Track the work on its GitHub issue with the `work-an-issue` skill: label it when you start, comment your plan and your report, and file an issue for anything you find outside the task.

A plugin turns one source's responses into `TickerItem`s. It never draws, never touches the network directly, and never knows about other plugins (ADR 0004, 0005).

1. Read `docs/data-sources.md` for the module: its item kind, its default and alternates, and its refresh rules. A new default provider must be free and need no key (ADR 0006); otherwise it's an alternate.
2. Copy the closest existing plugin folder (or `plugins/README.md`'s template) to `plugins/<id>/`. Never edit another plugin to fit yours.
3. Write `plugin.json`: `id`, `name`, `module` (scores, lines, odds, stocks, weather, headlines, clocks, or a new one), `provider`, `hosts` (every host it calls, nothing more), `needsKey`, `minRefreshMs`, and `configSchema` (JSON Schema; the settings form is built from it).
4. Record real responses into `fixtures/<id>/` with `pnpm fixtures:record <id>`, covering every state the source has (for scores: pre, in, post, postponed; for markets: open, closed; empty results; an error body). Strip anything personal. Note the date recorded in `fixtures/<id>/README.md`.
5. Write the failing tests first: the normalizer maps each fixture to the expected items; unknown or missing fields don't throw; a hostile string (HTML, a `javascript:` URL, a 10 KB title) comes out as safe, capped text.
6. Implement `index.ts` with `defineSource()` from `packages/plugin-sdk`: `fetch(ctx, config)` uses only `ctx.http` (naming a key with `auth: { secret }` when the provider needs one; plugins never read keys, ADR 0014), returns `{ items, nextRefreshMs }`, and never returns `nextRefreshMs` below `minRefreshMs`.
7. Keep fetch and normalize separate: `fetch` gets raw JSON / XML, a pure `normalize()` turns it into items. Only `normalize` needs fixtures.
8. Register it as a provider for its module in the module's fallback chain if it's built in. Add it to the table in `docs/data-sources.md`.
9. Write `plugins/<id>/README.md`: source, endpoints, terms of use, limits, refresh, what it must not do.

Checklist:
- [ ] Only hosts in `plugin.json` are called; no `fetch`, no Node APIs, no file access.
- [ ] Refresh never below the source's safe minimum; 429 / 5xx handled by the core's backoff.
- [ ] Fixture tests for every state; no live calls in tests or CI.
- [ ] Item text is plain text; URLs are http(s) only.
- [ ] No key in code, fixtures or logs.
- [ ] `docs/data-sources.md` updated.
