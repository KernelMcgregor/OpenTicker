# 2. A Tauri v2 desktop app that lives in the menu bar

Date: 2026-12-04

## Status
Accepted

## Context
The ticker must be a transparent, frameless, always-on-top, resizable window on Mac and Windows. A terminal or CLI can't draw that. Electron can, but ships a 100+ MB browser per install. Native Swift / WinUI means two codebases.

## Decision
Build with Tauri v2: a Rust core plus the system webview. The app runs as a menu-bar / tray accessory (no Dock icon, `LSUIElement` on Mac) with one ticker window and a settings window opened on demand. The command line is for development only; an optional `openticker` companion CLI may come later and only talks to the running app.

## Consequences
- Small installers and low memory; one codebase for Mac, Windows and (cheaply) Linux.
- Rendering is web tech (Canvas / WebGL), so the renderer is testable in a plain browser.
- Webview differences (WKWebView vs WebView2) must be checked on both platforms; CI runs on both.
- Transparency on Mac needs `macOSPrivateApi` (see ADR 0011).
