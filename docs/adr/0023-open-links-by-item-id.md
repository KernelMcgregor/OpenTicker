# 23. Clicked links are opened by the core, by item id

Date: 2026-12-06

## Status
Accepted

## Context
Clicking a headline opens it in the browser (spec, Headlines; #39). The ticker page knows each item's `url`, and the obvious route is the opener plugin's JavaScript API. But the page runs untrusted source text through its renderer and hosts the plugin worker; a page allowed to open any URL could be turned into a way to launch arbitrary links or schemes. CLAUDE.md says to open only http(s) URLs.

## Decision
- The page sends `open_item(source, id)`, never a URL. The core looks the item up among the items that source last published (`runtime::Board`), takes its `url`, checks it's http(s) again, and opens it with `tauri-plugin-opener` from Rust.
- No window is granted any `opener:` permission; only the ticker window may call `open_item`.
- An item the board doesn't hold, or one without an http(s) link, opens nothing.
- Which item is under the pointer is the renderer's job (`TapeView.itemAt`), by kind-agnostic spans: any item with a `url` is clickable, with no source-specific code (ADR 0004).

## Consequences
- A compromised page can at most open a link a source already gave, and only http(s).
- New dependency: `tauri-plugin-opener` (Rust side only). It opens with `open` on macOS and the shell on Windows.
- When the board shows news pages (Phase 5), "the story shown now" uses the same command.
