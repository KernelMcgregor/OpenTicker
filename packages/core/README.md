# packages/core

TypeScript, no framework, runs in any browser (so it's testable outside Tauri).

Owns:

- `src/generated/`: types generated from the Rust model by `ts-rs` (`TickerItem`, config, plugin manifest). Never edit by hand (ADR 0010).
- The layout engine: items + window size + mode in, positioned cells out, in LED units. Strip, column and board layouts.
- Card layout (`src/render/cards.ts`): one layout function per item kind that returns a card's width and draws it on the 32- or 16-row board (`layoutCard`). Clock, headline and game (matchup) cards so far; the quote card adds an entry to its table. Logos come in through `CardContext.logo` (the ticker's `LogoStore`); without one, cards draw placeholders.
- Channels (`src/render/channel.ts`, `channel-view.ts`): the side label, a channel's cards laid out once into a tape, its timing (hold, scroll to the right edge, hold, slide up), and `ChannelView`, which plays channels in the ticker window with compositor animations only. A channel is a label, a color and items: it never knows a source.
- The LED renderer: framebuffer, BDF font loading and `drawText` (with faux bold and tall), the type ladder (`led/type.ts`) and board palette with `ledSafe` (`led/palette.ts`), sprites, logo decoding (small, with size caps) and image down-sampling, the compositor (Canvas 2D first, WebGL later) (ADR 0003).
- The clean renderer: the same cells drawn with vector text.
- `src/render/target.ts`: the `Target` interface the layout draws through, with `LedTarget` (framebuffer + bitmap font) and `CleanTarget` (canvas text). Both measure with the LED font, so cells match.
- Animations and transitions, the interruption queue, reduce-motion fallbacks.
- The renderer playground (`pnpm playground`), its `/channels.html` page, its `/perf` page, its `/logos` page (drop a logo, see `ledLogo` at every size; the file never leaves the page), and the golden-image tests.

Plugins and the SDK import only `@openticker/core/types` (the item contract), never the renderer, which needs the DOM.

Must not: import or special-case any plugin; branch on anything but `item.kind`; touch the network or Tauri APIs (the ticker window in `apps/desktop` feeds it items).

Change it with the `renderer-change` skill.
