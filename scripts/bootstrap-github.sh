#!/usr/bin/env bash
# One-time GitHub setup for Open Ticker: labels, one milestone per build phase, an epic per phase,
# and one issue per build step (from scripts/seed-issues.json), linked as sub-issues of their epic
# and "blocked by" the step before them, so agents pick them up in order.
#
#   scripts/bootstrap-github.sh [owner/repo]        (default: KernelMcgregor/OpenTicker)
#
# Needs: gh (logged in with repo scope) and jq. Safe to re-run: labels are updated, milestones and
# issues that already exist (same title) are skipped.
set -euo pipefail

REPO="${1:-KernelMcgregor/OpenTicker}"
SEED="$(cd "$(dirname "$0")" && pwd)/seed-issues.json"
command -v gh >/dev/null || { echo "Install the GitHub CLI: https://cli.github.com"; exit 1; }
command -v jq >/dev/null || { echo "Install jq: https://jqlang.org"; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Run: gh auth login"; exit 1; }

# gh never needs stdin here except for --input; keep it off the while-loops' input.
ghq() { gh "$@" </dev/null; }

echo "== Labels on $REPO"
label() { ghq label create "$1" --repo "$REPO" --color "$2" --description "$3" --force >/dev/null && echo "  $1"; }
label "area: window & tray" "1d76db" "The Tauri shell: windows, transparency, snapping, tray, hotkeys, autostart"
label "area: renderer"      "5319e7" "Layout engine, LED and clean renderers, fonts, sprites, animations"
label "area: data core"     "0e8a16" "Rust scheduler, HTTP, rate limits, cache, keychain, config, plugin host"
label "area: sources"       "fbca04" "Built-in plugins and providers: scores, odds, stocks, weather, headlines, clocks"
label "area: settings"      "c5def5" "The settings window, profiles, import / export"
label "area: plugin sdk"    "bfd4f2" "Plugin SDK, third-party plugin loading and sandbox, author docs"
label "area: release"       "d93f0b" "Packaging, signing, notarization, auto-update, release workflow"
label "area: project"       "ededed" "README, docs, licence, repo tooling, landing page"
label "epic"                "3e4b9e" "A parent issue; its sub-issues are the PRs"
label "status: agent working" "f9d0c4" "An agent is on this issue now (card in In Progress)"
label "needs owner"         "b60205" "A decision or action only the owner can take"
label "bug"                 "d73a4a" "Something isn't working"
label "enhancement"         "a2eeef" "New feature or request"
label "documentation"       "0075ca" "Docs only"

echo "== Milestones"
existing_ms="$(ghq api "repos/$REPO/milestones?state=all&per_page=100" --jq '.[].title')"
jq -c '.milestones[]' "$SEED" | while read -r ms; do
  title="$(jq -r .title <<<"$ms")"
  if grep -Fxq "$title" <<<"$existing_ms"; then echo "  exists: $title"; continue; fi
  ghq api "repos/$REPO/milestones" -f title="$title" -f description="$(jq -r .description <<<"$ms")" >/dev/null
  echo "  $title"
done
ms_number() { ghq api "repos/$REPO/milestones?state=all&per_page=100" --jq ".[] | select(.title == \"$1\") | .number"; }

existing_issues="$(ghq issue list --repo "$REPO" --state all --limit 1000 --json title --jq '.[].title')"
# Creates an issue unless one with the same title exists; prints "number id".
create_issue() {
  local json="$1" milestone="$2" title num
  title="$(jq -r .title <<<"$json")"
  if grep -Fxq "$title" <<<"$existing_issues"; then
    num="$(ghq issue list --repo "$REPO" --state all --limit 1000 --json number,title --jq ".[] | select(.title == \"$title\") | .number" | head -1)"
  else
    num="$(jq -c --argjson m "$milestone" '{title, body, labels, milestone: $m}' <<<"$json" \
      | gh api -X POST "repos/$REPO/issues" --input - --jq .number)"
  fi
  echo "$num $(ghq api "repos/$REPO/issues/$num" --jq .id)"
}

echo "== Epics and issues"
prev_epic_id=""
jq -c '.epics[]' "$SEED" | while read -r epic; do
  ms="$(ms_number "$(jq -r .milestone <<<"$epic")")"
  read -r epic_num epic_id < <(create_issue "$epic" "$ms")
  echo "  #$epic_num $(jq -r .title <<<"$epic")"
  prev_id="$prev_epic_id"
  while read -r issue; do
    read -r num id < <(create_issue "$issue" "$ms")
    ghq api -X POST "repos/$REPO/issues/$epic_num/sub_issues" -F sub_issue_id="$id" >/dev/null 2>&1 || true
    # Each step waits for the one before it; a phase's first step waits for the previous phase's epic.
    if [ -n "$prev_id" ]; then
      ghq api -X POST "repos/$REPO/issues/$num/dependencies/blocked_by" -F issue_id="$prev_id" >/dev/null 2>&1 || true
    fi
    prev_id="$id"
    echo "    #$num $(jq -r .title <<<"$issue")"
  done < <(jq -c '.issues[]' <<<"$epic")
  prev_epic_id="$epic_id"
done

cat <<MSG

Done. Two things the script can't do:
  1. Create a GitHub Projects board named "Open Ticker" (columns: Backlog, Todo, In Progress,
     In Review, Done) under your account, and add this repo's issues to it (Settings > Workflows >
     "Auto-add to project").
  2. Add repository secrets: PROJECT_TOKEN (classic token, repo + project scopes) and
     CLAUDE_CODE_OAUTH_TOKEN (from "claude setup-token").
MSG
