# 11. Distribute outside the Mac App Store

Date: 2026-12-04

## Status
Accepted

## Context
A transparent Tauri window on Mac needs `macOSPrivateApi`, which the App Store rejects.

## Decision
Ship signed and notarized DMGs (Mac) and signed MSI / NSIS installers (Windows) from GitHub Releases, built by GitHub Actions on each tag, with auto-update via `tauri-plugin-updater`.

## Consequences
- Normal for open-source Mac utilities; needs an Apple Developer ID and a Windows code-signing certificate before public release (Phase 10).
- Until signing is set up, builds are for the owner's own machine only.
