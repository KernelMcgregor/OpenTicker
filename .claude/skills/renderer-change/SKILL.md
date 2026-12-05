---
name: renderer-change
description: Use for any change to the layout engine, the LED or clean renderer, the compositor, bitmap fonts, sprites, transitions or animations (packages/core renderer code, assets/).
---

# Change the renderer

Track the work on its GitHub issue with the `work-an-issue` skill.

The LED look is the product's identity (ADR 0003). Treat every change here as visual and performance risk.

1. Read `docs/design.md` in full before planning.
2. Add or update golden-image snapshot tests first: render fixed items at fixed sizes (strip 24 px tall, column, board, full screen) in both styles, and compare against committed PNGs. Include an edge case: a long headline, a 3-digit score, an empty module, a stale item.
3. LED style draws on whole LEDs only. No anti-aliasing, no fractional positions, no canvas text APIs in the LED path; text comes from the bitmap fonts.
4. Keep the layout engine pure: items + size + mode in, positioned cells out. No source-specific branches; dispatch on `item.kind` only.
5. Respect reduced motion: every new animation has a still or paged fallback.
6. Measure: run the playground's perf page (`pnpm playground`, then `/perf`) before and after, and read CPU from the OS on a release build of the app (`top` on the app and its WebKit processes, averaged over 30 s). Strip scroll under 2% of total CPU (all cores), 60 fps full screen. Attach both numbers to the PR.
7. Screenshot the playground (Playwright) for every layout × style the change touches and attach them to the PR.
8. New fonts or sprites: public domain or OFL only, license file next to the asset in `assets/`.

Checklist:
- [ ] Golden images updated on purpose, with the reason in the PR.
- [ ] Perf numbers before and after.
- [ ] Screenshots attached.
- [ ] No `item.source` or plugin id checks anywhere in the renderer.
