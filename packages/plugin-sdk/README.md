# packages/plugin-sdk

What a plugin author imports: `defineSource()`, the `ctx` types (`ctx.http`, `ctx.log`; keys are named in `ctx.http` options, never read, ADR 0014), item builder helpers, and a local runner that prints a plugin's items from a fixture or a live call (`npx openticker-plugin run ./my-plugin`).

Module interfaces live beside it, one file each, so providers of one module share their item and pacing without importing each other (ADR 0004): `@openticker/plugin-sdk/stocks` has the stocks module's `QuoteProvider` (read one symbol into a `Quote`) and `defineQuoteSource()`, which turns any provider into a source: the watchlist (`symbols`, then `coins`), change and percent from the previous close, the STOCKS and CRYPTO channels (each quote's `group`, from the provider's `crypto` flag, ADR 0032 / 0033) with a rank on each, and one request per symbol spread across a pass that US market hours set (30 s open, 2 min pre-market and after-hours, 30 min closed; a coin, always `open`, keeps the open pace). The US exchange calendar is `src/market-hours.ts`, with its holidays and early closes in one dated file, `src/us-market-holidays.ts`: a test fails 90 days before the list runs out, so it gets renewed. No network calendar.

Built-in plugins in `plugins/` use exactly this package, nothing more, so they double as examples.

Must not: give plugins raw `fetch`, file, shell or Tauri access (ADR 0005), or re-declare types that `packages/core/src/generated` owns. A breaking change bumps the plugin API version.
