# 26. The core caches logo downloads; the ticker makes and keeps the LED art

Date: 2026-12-06

## Status
Accepted

## Context
ADR 0018 says logos are processed once and cached by source, key, size and pipeline version, and `docs/logos.md` suggested caching each result as a small PNG on disk. But the pipeline (`ledLogo`) is a pure TypeScript function in `packages/core`, run in the ticker. Only the Rust core touches the disk and the network (ADR 0005). Writing the results to disk would need a new command for the webview to write files, or a second copy of the pipeline in Rust.

## Decision
- The core caches each logo's original download, with its validators, for 30 days in its SQLite cache (a `logos` table, apart from data responses), and serves it to the ticker through the `logo` command. It fetches only logo URLs that are on the board, on hosts the source declares (#212).
- The ticker decodes the logo small (`decodeLogo`) and runs `ledLogo`, and keeps the LED art in memory, keyed by URL, box, outline color and `LOGO_PIPELINE_VERSION`. Nothing it makes is written to disk.

## Consequences
- After a restart the LED art is made again from the cached bytes: well under a millisecond per logo at 24×24, and no network.
- A pipeline change needs only a bump of `LOGO_PIPELINE_VERSION`; nothing on disk goes stale.
- The webview never gets file access.
