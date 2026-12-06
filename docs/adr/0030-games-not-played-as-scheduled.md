# 30. Games not played as scheduled keep their state and carry a label

Date: 2026-12-06

## Status
Accepted (owner's decision on #245; extends the item model of ADR 0010)

## Context
`GameState` is `pre | in | post`. ESPN also lists games that are postponed, canceled, suspended, forfeited or abandoned. The ESPN normalizer left them out, since no state fits them, so someone following a team never learned that its game was off. Shown as they are, they'd read wrong: ESPN marks a canceled MLB game `post` with scores of 0, which the card would draw as `FINAL 0-0`.

Two ways were open:
- a new `GameState` such as `off`: a new value of an existing field breaks older readers, so it would bump the plugin API version (ADR 0010);
- keep the three states and add an optional label.

## Decision
- **`GameState` stays `pre | in | post`.** A game keeps the state its source gives it.
- **`GameItem` gets an optional `statusLabel`:** a short label for a game that isn't being played as scheduled. The ESPN normalizer maps `STATUS_POSTPONED` to `PPD`, `STATUS_CANCELED` to `CANC`, `STATUS_SUSPENDED` to `SUSP`, `STATUS_FORFEIT` to `FFT` and `STATUS_ABANDONED` to `ABD`, and stops leaving these games out.
- **A labelled game carries no scores**, nor a period, clock, overtime or final note: the source's numbers for such a game (`0-0`) aren't a result.
- **The card shows the label where the time or score goes, muted, and nothing else:** after the logos at row 11 in Title on the 32-row matchup; after `@` and the home logo, in place of the start time, on the one-line matchup. It never shows `FINAL` or a score for a labelled game, whatever its state.
- The field is optional, so the change doesn't break anything and the plugin API version stays at 1.

## Consequences
- A followed team's postponed or canceled game shows on the board instead of disappearing.
- A plugin that knows nothing of the label still works; the renderer draws any short label it's given (capped at 5 characters), so other sources can use their own.
- A labelled game is neither live nor a game today for the adaptive refresh: a postponed game's old start time or a suspended game's `in` state never holds the 15 s pace.
- Game events (#47) must not raise `game_final` or `score_changed` for a labelled game, whatever its state.
- A suspended game's score so far isn't shown. If that's wanted later, it's a card change for `SUSP`, not a model change.
