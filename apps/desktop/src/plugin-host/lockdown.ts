// Imported first by the worker, so it runs before any plugin module: plugins reach the network
// only through `ctx.http` (ADR 0014). Defence in depth for first-party code, not a sandbox: a
// dynamic `import()` of a URL can't be blocked from here, and the worker gets no CSP of its own
// (#161). Phase 9 adds the real sandbox.

/** Globals a plugin could use to reach the network or load code on its own. */
export const BLOCKED = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "WebSocketStream",
  "EventSource",
  "WebTransport",
  "importScripts",
  // A nested worker starts with a fresh `fetch`.
  "Worker",
  "SharedWorker",
  // `Cache.add` fetches; `FontFace` loads URLs.
  "caches",
  "FontFace",
] as const;

for (const name of BLOCKED) {
  try {
    Object.defineProperty(globalThis, name, {
      value: undefined,
      writable: false,
      configurable: false,
    });
  } catch {
    // Already locked, or not defined here.
  }
}
