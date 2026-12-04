# 3. Pixel-first LED renderer, with a clean style on the same layout

Date: 2026-12-04

## Status
Accepted

## Context
The LED look is the product's identity. Drawing ordinary text and then adding a dot filter smears at most sizes and never looks like a real sign.

## Decision
Everything is laid out in LED units and rasterized into a virtual framebuffer (`cols × rows` of RGB) with bitmap fonts and pixel sprites, then composited as dots (Canvas 2D first, a WebGL shader later). Window sizes snap to whole LEDs. The clean style reuses the same layout cells and draws them with vector text instead.

## Consequences
- The LED look stays crisp at any window size, and a physical LED panel output stays possible later.
- Every layout must be expressible in LED units; designs that need sub-pixel detail belong to the clean style only.
- Renderer changes are checked with golden-image snapshots and a performance budget (`renderer-change` skill).
