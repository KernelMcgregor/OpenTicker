# 25. Headline feeds come from a fixed list of hosts

Date: 2026-12-06

## Status
Accepted (the owner chose option (c) in #196)

## Context
Each plugin may reach only the hosts in its `plugin.json` (ADR 0005). The spec promised "any RSS / Atom feed", but `rss-headlines` declares 11 hosts (the default feeds plus the outlets listed in `docs/data-sources.md`), so a feed on any other site is refused. The options were: hosts the user approves in config, letting `getFeed` reach any host, or keeping the list fixed.

## Decision
- The headlines plugin reads feeds only from the hosts in its `plugin.json`. Google News covers any topic or search (`news.google.com/rss/search?q=…`), so most needs are met without new hosts.
- A site people ask for is added to `plugin.json` and `docs/data-sources.md` in a normal PR, while the manifest allows it (16 hosts, `MAX_HOSTS`).
- No user-granted hosts and no wildcard for now.

## Consequences
- The core's network boundary stays the same for every plugin: what a plugin can reach is reviewed in code.
- Feeds on other sites wait for a PR. If requests outgrow 16 hosts, revisit with a new ADR (user-approved hosts were the preferred alternative).
- OPML import (#198) imports only feeds on the declared hosts and reports the rest.
