#!/usr/bin/env bash
# story: BUG-2026-12-08-blind-spots-status-parser-vacuous
# Regression: blind-spots reads story status from execution-status.yaml `stories:`,
# so verify-gap fires for a done story without evidence and stays quiet when evidence exists.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENGINE="$REPO_ROOT/scripts/lib/blind-spots.js"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/specs/verifications" "$TMP/specs/epics"
cat > "$TMP/specs/execution-status.yaml" <<'YAML'
development_status:
  e01: done
stories:
  e01s01:
    status: done
  e01s02:
    status: done
  e01s03:
    status: todo
YAML
touch "$TMP/specs/verifications/e01s02-verify.yaml"

run_engine() {
  node "$ENGINE" "$TMP" "$TMP/specs/blind-spots.json" "$TMP/specs/execution-status.yaml" \
    "$TMP/specs/traceability-matrix.json" "$TMP/specs/verifications" "$TMP/specs/epics"
}

FAILURES=0
fail() { echo "FAIL: $1"; FAILURES=$((FAILURES + 1)); }

set +e; out="$(run_engine 2>&1)"; rc=$?; set -e
[[ $rc -eq 1 ]] || fail "expected exit 1 on a HIGH finding, got $rc"
grep -q 'verify-gap: Story e01s01 is marked done' <<<"$out" || fail "no verify-gap for done story e01s01 without evidence"
grep -q 'e01s02' <<<"$out" && fail "verify-gap reported for e01s02, which has evidence"
grep -q 'e01s03' <<<"$out" && fail "verify-gap reported for e01s03, which is todo"

if [[ $FAILURES -gt 0 ]]; then
  printf '%s\n' "$out"
  exit 1
fi
echo "PASS: blind-spots reads story status from stories:"
