# plugins/open-meteo

Module: weather (default). Built in: Phase 4.

**Source:** Open-Meteo forecast and geocoding APIs. No key; non-commercial; attribution required (shown in About).

**Produces:** Geocode each place once, then current conditions plus daily high / low and precipitation chance every 15 min. Weather codes map to pixel sprites.

**Must not:** call hosts not in `plugin.json`, refresh below its `minRefreshMs`, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/open-meteo/`.
