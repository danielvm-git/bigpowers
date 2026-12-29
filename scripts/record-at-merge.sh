#!/usr/bin/env bash
# story: e96s02 e96s04
# record-at-merge.sh — one ledger row per merged story, without anyone asking for it.
#
# Usage:
#   record-at-merge.sh --ledger <file> [--pr N] [--recent COUNT] [--repo owner/name]
#   record-at-merge.sh --publish [--pr N] [--recent COUNT] [--repo owner/name]
#
# --publish writes to the `metrics` branch of origin and pushes it, so recording never
# needs a push to main. .github/workflows/record-merge.yml runs it after every merge.
# --recent also fills in any of the last COUNT closed PRs that has no row yet.
# Needs gh and node.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BRANCH="metrics"
LEDGER="specs/metrics/merge-ledger.jsonl"
PUSH_TRIES=5

open_branch() { # $1 = worktree dir, checked out at origin's metrics branch (or a new orphan)
  git worktree prune
  if git ls-remote --exit-code --heads origin "$BRANCH" >/dev/null 2>&1; then
    git fetch -q origin "$BRANCH"
    git worktree add -q --detach "$1" FETCH_HEAD
  else
    git worktree add -q --detach "$1"
    git -C "$1" checkout -q --orphan "bp-metrics-$$"
    git -C "$1" rm -rqf .
  fi
}

close_branch() {
  git worktree remove --force "$tmp/wt" >/dev/null 2>&1 || true
  git branch -q -D "bp-metrics-$$" >/dev/null 2>&1 || true
}

publish() {
  local try
  tmp="$(mktemp -d)" # global: the EXIT trap reads it
  trap 'close_branch; rm -rf "$tmp"' EXIT
  for try in $(seq 1 "$PUSH_TRIES"); do
    open_branch "$tmp/wt"
    node "$HERE/lib/record-at-merge.js" "$@" --ledger "$tmp/wt/$LEDGER"
    [ -f "$tmp/wt/$LEDGER" ] || { echo "record-at-merge: nothing to record"; return 0; }
    git -C "$tmp/wt" add "$LEDGER"
    if git -C "$tmp/wt" diff --cached --quiet; then echo "record-at-merge: nothing new"; return 0; fi
    git -C "$tmp/wt" commit -q --no-verify -m "chore(metrics): record merged stories"
    if git -C "$tmp/wt" push -q origin "HEAD:refs/heads/$BRANCH"; then return 0; fi
    echo "record-at-merge: push lost a race, retrying ($try/$PUSH_TRIES)" >&2
    close_branch
  done
  echo "record-at-merge: could not push $BRANCH" >&2
  return 1
}

if [ "${1:-}" = "--publish" ]; then
  shift
  publish "$@"
else
  exec node "$HERE/lib/record-at-merge.js" "$@"
fi
