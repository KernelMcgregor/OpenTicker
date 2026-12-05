# 13. LEDs are flat by default; glow is optional

Date: 2026-12-05

## Status
Accepted

## Context
`docs/design.md` and the spec called for a soft glow (bloom) around lit LEDs by default. While building the compositor (#21, #23), the owner looked at the ticker running on their Mac and preferred flat, sharp dots without a glow. Separately, the two glow implementations tried so far (a canvas `filter` blur, then canvas shadows) didn't render in macOS's WKWebView, though both did in Chrome.

## Decision
- **Default:** lit LEDs are flat, with no glow (`glow: 0` in `DEFAULT_LED_STYLE` and the spec's config example).
- **Glow stays a setting:** the spec lists glow strength among the LED settings. When turned on, the compositor draws it from a one-pixel-per-LED layer scaled up with image smoothing, under the dots.
- **Before Settings exposes glow (Phase 8):** it must be confirmed to render in WKWebView (#133).

## Consequences
- The default look is crisper and cheaper: no glow pass each frame.
- design.md's "glowing" wording is updated. The unlit-dots, gap and dot-shape rules are unchanged.
