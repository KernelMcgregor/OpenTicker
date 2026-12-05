# 14. Built-in plugins run in a Web Worker; Rust does their HTTP

Date: 2026-12-05

## Status
Accepted

## Context
Plugins are TypeScript (`defineSource()`, ADR 0004), but only the Rust core may touch the network (ADR 0005). The build plan had no step saying where built-in plugins run before the Phase 9 sandbox, or how `ctx.http` reaches Rust (#85). Phase 4 also said to parse RSS with `feed-rs`, a Rust crate, from a TypeScript plugin. And the spec gave plugins `ctx.secrets.get("apiKey")`, while ADR 0008 says keys never reach plugin code.

The owner chose the Web Worker option over a hidden webview, and over porting the built-in plugins to Rust.

## Decision
- **Where plugins run:** built-in plugins run in one Web Worker started by the ticker window. The worker has no DOM, no Tauri globals and no `fetch`.
  - Its code lives in its own folder, `apps/desktop/src/plugin-host/`.
  - The worker bundle is the only code that imports plugins; the renderer, the layout engine and `packages/core` still never do (ADR 0004).
- **When they run:** the Rust scheduler decides when a plugin is due. It asks the worker to run that plugin's `fetch(ctx, config)`, tagging the request with a one-time request id, and waits with a timeout.
- **`ctx.http`:** `getJson`, `getText` and later `getFeed` are messages that the window forwards to a Tauri command.
  - Rust finds the plugin from the request id, never from a plugin id the webview sends.
  - It checks the URL against that plugin's `plugin.json` hosts and fetches through the shared `HttpClient`, which applies the rate limits, `ETag` handling and cache.
  - `getFeed` parses RSS / Atom with `feed-rs` in Rust and returns normalized JSON.
- **Results:** the worker sends the items and an optional `nextRefreshMs` back to Rust. Rust treats them as untrusted data before it caches them or emits them:
  - it validates the items and caps lengths;
  - it overwrites each item's `source` with the plugin's id, so no plugin can pose as another;
  - it clamps `nextRefreshMs` to at least the manifest's `minRefreshMs`.
- **Keys:** a plugin never reads a key. It names a secret in a request's options, for example `ctx.http.getJson(url, { auth: { secret: "apiKey", header: "X-Api-Key" } })`, or `{ secret, query: "token" }` for providers that take the key in the URL.
  - The core looks the secret up under the requesting plugin's own id (`<plugin>/<name>`), so a plugin can only name its own keys.
  - It adds the key to that request only, and only for a host the plugin declared.
  - Requests carrying a key aren't written to the disk cache with the key in them; cache keys are hashed (#28).
  - `ctx.secrets` is removed from the plugin API.
- **Phase 9:** third-party plugins use the same boundary, hardened (one worker per plugin, permission prompts), instead of a replacement.

## Consequences
- Built-in plugins stay TypeScript and use exactly the public API, so they remain examples (ADR 0004).
- Plugins only run while the ticker window is loaded. If the window reloads, pending fetches time out and the scheduler retries with backoff.
  - WebKit and WebView2 may throttle scripts in a hidden or covered window. Rust still decides when fetches happen, but the request timeout must allow for slow scripts (untested on Windows for now).
- A plugin can't reach another plugin's hosts. It can't see keys either, including its own.
- Every HTTP call costs one webview-to-Rust round trip. That's negligible at the refresh-policy intervals.
