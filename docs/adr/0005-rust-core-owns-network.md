# 5. The Rust core does all network I/O, caching and scheduling

Date: 2026-12-04

## Status
Accepted

## Context
Webview `fetch` hits CORS on most public APIs, third-party plugins shouldn't get raw network or file access, and polling must stay inside each source's rate limits.

## Decision
Only the Rust core makes HTTP requests (`reqwest`), through a per-host rate limiter (`governor`), with ETag / If-Modified-Since and an on-disk cache (SQLite). Plugins call `ctx.http` and may reach only the hosts declared in their `plugin.json`. The scheduler owns every refresh interval, applying the refresh policy in `docs/data-sources.md`.

## Consequences
- No CORS problems; one place to enforce budgets, backoff and offline behaviour.
- The ticker starts instantly from cache and keeps working offline, marking stale items.
- Plugins can't exfiltrate data to undeclared hosts.
