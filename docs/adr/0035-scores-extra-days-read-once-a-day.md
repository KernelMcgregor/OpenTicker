# 35. A scores channel's other days are read once a day

Date: 2026-12-07

## Status
Accepted (#264, #248). Adds a row to the refresh policy in `docs/data-sources.md` and fills in the spec's sports time window (`docs/spec.md`, Sports scores, 4).

## Context
The spec's time window is "last night's results, today's games, and the next N days" (`window: { pastDays, futureDays }`), and the refresh policy promises one fetch of yesterday's finals each morning. ESPN's scoreboard gives one day per request: `?dates=yyyymmdd` works, a range (`?dates=20261206-20261209`) answers HTTP 400 (checked 2026-12-07). Reading every day of the window on every refresh would multiply the 15 s live pace by the window's length for every league, for finals that don't change and schedules that barely do.

## Decision
- Today's board is read on every refresh, as before. Each other day in the window is one `?dates=` request per league, read **once a day** after today's boards in a normal refresh, and kept in the plugin worker's memory.
- Days are **ESPN's (US Eastern)**, wherever the user is, since its default board and `dates` days follow them: counted locally, "yesterday" at 5 am in Paris is a day ESPN is still playing, and in Sydney ESPN's today.
- Past days are read only from **05:00 Eastern** and keep **finals only** (and games not played as scheduled), so a game still being played is never kept as it stood. They show until the league's **first game of the day starts**, then the channel is about today.
- Without `window`, the window is `pastDays: 1, futureDays: 0`: that is the morning fetch of yesterday's finals. Bounds: `pastDays` 0–2, `futureDays` 0–3.
- At most **15** requests per refresh in all, today's boards first (the last starts about 14 s in; with the core's 10 s request timeout it ends inside the 30 s fetch timeout). While extra days are left, the next refresh is within 2 min. A day that fails is asked for again after 30 min; a 429 fails the refresh, keeping the days already read.
- Past days' games never set the refresh pace; the next days' games do only as ADR 0034 already says (a start 10 min away).

## Consequences
- One extra request per league and window day per day instead of one per refresh, plus a re-read whenever the plugin worker starts again (each app restart or ticker page reload).
- A user far from US Eastern sees ESPN's days, not their own: in Sydney, "last night" is the US evening.
- The next days' start times and lines can be up to a day old; today's board is always fresh, and a game becomes today's the next day.
