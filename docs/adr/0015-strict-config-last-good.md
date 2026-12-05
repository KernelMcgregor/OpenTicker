# 15. config.json rejects unknown fields and keeps the last good config

Date: 2026-12-05

## Status
Accepted

## Context
`config.json` is meant to be edited by hand and shared (ADR 0008). A typo like `"sped": 80` would silently do nothing if unknown fields were ignored. But rejecting them means a file written by a newer version (with fields this one doesn't know) is invalid to an older one.

## Decision
- Unknown fields are rejected, at every level, with a message naming the field.
- Every known field has a default, so a partial file is fine.
- An invalid file is never overwritten. The app reports it and keeps running on the last good config. At startup, with no good config yet, that's the defaults, until the file is fixed.
- A missing file is written with the defaults.

## Consequences
- Typos are caught instead of silently ignored.
- After a downgrade, a file with newer fields falls back to the defaults (with a clear error) until the new fields are removed. If that becomes a real problem, a `version` field can let older versions ignore fields from newer ones.
- The settings window (Phase 8) writes only known fields, so it can't produce a file its own version rejects.
