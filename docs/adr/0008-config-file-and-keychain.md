# 8. One JSON config file; secrets in the OS keychain

Date: 2026-12-04

## Status
Accepted

## Context
Settings should be shareable and diff-able, but API keys must never be committed or shared with them.

## Decision
All settings live in one `config.json` in the app's config folder, validated on load and watched for changes. API keys are stored only in the OS keychain (`keyring` crate) and read by the core; they never appear in the config, logs, plugin code or the webview.

## Consequences
- A setup can be exported, shared or put under version control safely.
- Profiles are named copies of the config.
