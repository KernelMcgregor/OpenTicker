# 16. Icon names are one generated list; unknown names draw nothing

Date: 2026-12-05

## Status
Accepted

## Context
`WeatherItem.icon` was a free string, and `TextItem.icon` had no vocabulary. The renderer only has sprites for eight names, so a plugin could send anything and get no icon, with nothing checked at compile time (#124).

## Decision
- **One list:** icon names are the `Icon` enum in the Rust model (ADR 0010): `sun`, `moon`, `cloud`, `partly-cloudy`, `rain`, `snow`, `storm`, `fog`. It's generated as a TS union, and both `WeatherItem.icon` and `TextItem.icon` use it.
- **Sprites must match:** the renderer's sprites are type-checked against the union, so a missing or extra sprite fails the build. A new pictogram goes into the enum and the sprites together.
- **Unknown names don't fail:** a name this version doesn't know deserializes as `unknown` and draws no icon. Newer or older plugins never fail an item over an icon (like unknown kinds, #116).
- **No plugin API version bump:**
  - the wire format is unchanged: still a string, and any value is accepted;
  - only the TS type narrows, which affects code compiled against the SDK. That's all first-party until the SDK is published (Phase 9).
  - `PLUGIN_API_VERSION` stays 1.

## Consequences
- Plugin authors get the valid names from their editor. `unknown` is in the union because the core sends it on (from the cache, for one); plugins shouldn't send it.
- An unknown name is stored as `unknown` once the core has read it, so a later version that knows the name shows no icon for cached items until the next refresh, the same as unknown kinds turning into text.
- A plugin sending a typo gets no icon, not an error. The weather plugin's fixture tests catch that for built-ins.
