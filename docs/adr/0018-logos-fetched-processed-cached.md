# 18. Logos are fetched at runtime, turned into LED art, and cached; never bundled

Date: 2026-12-05

## Status
Accepted

## Context
The reference look depends on team, company and crypto logos. Logos are trademarks, so they can't be committed or shipped. Users and the LED-scoreboard community can make better pixel versions than any automatic down-sampling.

## Decision
- **Sources** (all free, no key, by default): ESPN's `team.logo` URLs for pro and college teams and leagues; the `us-stock-logos` set on jsDelivr for stocks and ETFs; `nvstly/icons` for crypto. Keyed logo APIs (Logo.dev, Brandfetch, LogoKit) are optional alternates. Indexes, futures and rates use our own sprites.
- **Pipeline:** one pure function turns any image into LED art at 24, 22 or 14 LEDs (trim, fit, alpha threshold, lift darks, quantize to 12 colors, saturate, optional outline), cached by source, key, size and pipeline version.
- **Logo packs:** users can install folders of hand-drawn pixel logos that override the automatic ones. We don't ship packs.
- **Placeholders** (lettermark tile, team-color disc) are designed, not broken-image icons.
- Everything goes through the Rust core and declared hosts; refresh every 30 days; at most 2 logo requests a second per host.

## Consequences
- No logo ever enters the repo, tests or golden images; tests use synthetic images.
- New declared hosts: `a.espncdn.com` for `espn-scores`, `cdn.jsdelivr.net` for the stocks and crypto plugins.
- The About screen carries a trademark notice.
- The details live in `docs/logos.md`.
