---
name: release
description: Use for packaging, code signing, notarization, installers, auto-update and the release workflow (Phase 10, and any change to them after).
---

# Release

Track the work on its GitHub issue with the `work-an-issue` skill.

1. Read ADR 0011 and the Tauri v2 "Distribute" docs for the installed Tauri version.
2. Secrets (Apple Developer ID certificate, notarization credentials, Windows signing certificate, updater private key) live only in GitHub Actions secrets. Never commit them, print them or write them to artifacts. Adding or rotating one needs the owner: file the issue with `needs owner`.
3. The release workflow builds on a version tag with `tauri-action`, for macOS (universal) and Windows, and drafts a GitHub Release. A person publishes the draft.
4. Version numbers come from one place (`apps/desktop/src-tauri/tauri.conf.json`), bumped in the release PR with a changelog entry generated from conventional commits.
5. Check the downloaded artifacts by hand before publishing: installs without warnings, launches, ticker shows, auto-update finds the next version.

Checklist:
- [ ] No secret in the repo, logs or artifacts.
- [ ] Artifacts installed and launched on Mac (and Windows if available); say which.
- [ ] Release notes written for users, not developers.
