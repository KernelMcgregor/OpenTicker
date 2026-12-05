# packages/plugin-sdk

What a plugin author imports: `defineSource()`, the `ctx` types (`ctx.http`, `ctx.log`; keys are named in `ctx.http` options, never read, ADR 0014), item builder helpers, and a local runner that prints a plugin's items from a fixture or a live call (`npx openticker-plugin run ./my-plugin`).

Built-in plugins in `plugins/` use exactly this package, nothing more, so they double as examples.

Must not: give plugins raw `fetch`, file, shell or Tauri access (ADR 0005), or re-declare types that `packages/core/src/generated` owns. A breaking change bumps the plugin API version.
