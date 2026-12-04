---
name: fix-source-adapter
description: Use when a source's API changed, broke, started returning errors, or items look wrong (ESPN, Yahoo, Kalshi, Polymarket, league feeds, RSS feeds).
---

# Fix a source adapter

Track the work on its GitHub issue with the `work-an-issue` skill.

Unofficial sources change without notice. The fix must stay inside one plugin folder.

1. Reproduce: record a fresh response with `pnpm fixtures:record <id>` and diff it against the saved fixture. Write down exactly what changed (field renamed, nesting, new status value, auth now required, endpoint gone).
2. Add the new response as a fixture **next to** the old one (`fixtures/<id>/<case>-<yyyy-mm-dd>.json`). Keep the old one: both shapes must parse while the source rolls out the change.
3. Write the failing test against the new fixture first.
4. Fix `normalize()` in the plugin. Don't touch `packages/core`, the renderer or another plugin.
5. If the endpoint is gone or now needs a key or payment: don't add a key to a default provider (ADR 0006). Make the fallback provider the default in the module's chain, update `docs/data-sources.md`, write an ADR, and file an issue for the dropped provider.
6. Run the whole plugin's tests and the module's fallback tests. Show the output.

Never "fix" a broken source by polling more often, scraping a web page instead of its API or feed, or rotating user agents.
