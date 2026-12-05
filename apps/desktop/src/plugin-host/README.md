# apps/desktop/src/plugin-host

Runs the built-in plugins in a Web Worker started by the ticker page (ADR 0014).

- `host.ts` (page): starts the worker, forwards the core's `plugin:fetch` events in, and the worker's `ctx.http` calls and results out to the `plugin_http` / `plugin_result` commands. Then tells the core it's ready.
- `worker.ts` (worker): `lockdown.ts` first, then the plugins (`plugins.ts`), then the message handler (`protocol.ts`, pure and unit-tested).

Owns: the only code that imports plugins. The renderer, layout engine and `packages/core` never do (ADR 0004).

Must not: give plugins network, file or Tauri access of their own (everything goes through `ctx.http` and the core's checks), read keys, or trust anything a plugin returns (the core validates it).
