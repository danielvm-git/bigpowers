#!/usr/bin/env bash
# story: BUG-001
# Regression: a story's done-ness in its epic.yaml matches specs/execution-status.yaml.
# 79 stories in 16 done epics said todo/backlog/blocked in epic.yaml while
# execution-status.yaml said done, so dashboards and blind-spots disagreed.
# Usage: bash tests/test-story-status-drift.sh            (fixture self-test + this repo)
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CHECK="$REPO_ROOT/scripts/lib/story-status-drift.js"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

make_fixture() { # $1 = epic.yaml status for e01s01
  rm -rf "$TMP/specs"; mkdir -p "$TMP/specs/epics/archive/e01-x"
  printf 'stories:\n  e01s01:\n    status: done\n  e01s02:\n    status: backlog\n' > "$TMP/specs/execution-status.yaml"
  printf 'id: e01\nstatus: done\nstories:\n  - id: e01s01\n    status: %s\n  - id: e01s02\n    status: todo\n' "$1" \
    > "$TMP/specs/epics/archive/e01-x/epic.yaml"
}

make_fixture todo
if node "$CHECK" "$TMP/specs" >/dev/null 2>&1; then
  echo "FAIL: drift (epic.yaml todo, execution-status done) was not reported"; exit 1
fi
make_fixture done
node "$CHECK" "$TMP/specs" >/dev/null || { echo "FAIL: aligned fixture reported drift (todo vs backlog are both not done)"; exit 1; }

node "$CHECK" "$REPO_ROOT/specs"
