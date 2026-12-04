---
name: ui-screen
description: Use when building or changing any screen or component in the settings window (apps/desktop/src/settings).
---

# Build a settings screen

Track the work on its GitHub issue with the `work-an-issue` skill.

1. Read `docs/design.md` ("Settings window") and the spec's Settings section first.
2. Forms for a module come from its plugin's `configSchema`. Never hand-build a form for one plugin; improve the generic form renderer instead.
3. Every change applies live to the ticker through the config (ADR 0008); the preview strip at the top shows it.
4. Keys are entered in "Sources and keys" and go straight to the keychain through a Tauri command. The webview never reads a stored key back; show only "saved" and the last four characters.
5. Build every state: empty (no modules), loading, error (source failing, shows its last error and the fallback in use), populated.
6. Keyboard navigation and visible focus everywhere; WCAG AA contrast; respect reduced motion.
7. Use the `frontend-design` plugin for the visual pass, kept native-feeling. Open the screen with Playwright, screenshot each state and attach them to the PR.

Checklist:
- [ ] Screenshots of each state attached.
- [ ] No plugin-specific code in the settings UI.
- [ ] Types come from `packages/core/src/generated`.
