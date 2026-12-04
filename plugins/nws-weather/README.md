# plugins/nws-weather

Module: weather (alternate, US). Built in: Phase 4 or later, after open-meteo (optional).

**Source:** National Weather Service `api.weather.gov` (`/points/{lat},{lon}` then the forecast URL it returns). No key; a `User-Agent` with contact is required; about 1 request a second at most.

**Produces:** Same weather items, plus official alerts as high-priority text items.

**Must not:** call hosts not in `plugin.json`, refresh below its `minRefreshMs`, return HTML or non-http(s) URLs, or log a key. Fixtures: `fixtures/nws-weather/`.
