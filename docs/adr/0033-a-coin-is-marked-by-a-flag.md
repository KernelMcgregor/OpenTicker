# 33. A quote says it's a coin with a flag

Date: 2026-12-06

## Status
Accepted (#52; extends the item model of ADR 0010)

## Context
The board draws stocks and coins differently (docs/design.md, Stock and Crypto). A coin's card has no rank box, shows the coin's name after the symbol and `24H` after the change. `QuoteItem` had no way to say which one it is.

Three ways were open:
- read it from the symbol (`BTC-USD`). That is Yahoo's convention, not every source's (`BINANCE:BTCUSDT`), so the renderer would learn a source's format (ADR 0004);
- read it from `marketState`. That field is about trading hours (#51), and a coin's market is simply always open;
- an optional flag on the item, set by the provider, which knows what it fetched.

## Decision
- **`QuoteItem` gets an optional `crypto: bool`.** The provider sets it for a coin. Yahoo marks these with `meta.instrumentType` `CRYPTOCURRENCY`.
- **The card reads only this flag.** It never looks at the symbol or the source. When the flag is set, the card has no rank box, the name in Small muted, and `24H`.
- **The card draws `symbol` as given,** so a provider sends the symbol the board should show (`BTC`, not `BTC-USD`).
- The field is optional, so nothing breaks and the plugin API version stays at 1.

## Consequences
- A provider that doesn't set the flag gets the stock card for its coins: still correct, just without the coin's name and `24H`.
- Any later source of coins (a dedicated crypto API) uses the same flag; the renderer doesn't change.
