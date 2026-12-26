#!/usr/bin/env bash
# story: BUG-2026-12-08-blind-spots-status-parser-vacuous
# story: BUG-2026-12-20-done-stories-missing-verify-evidence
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

# Baseline: it silences the stories it lists, by exact id, and nothing else.
BASELINE="$TMP/specs/verifications/verify-gap-baseline.yaml"
cat >> "$TMP/specs/execution-status.yaml" <<'YAML'
  e01s010:
    status: done
  e02s01:
    status: done
  e99s01:
    status: done
YAML
cat > "$BASELINE" <<'YAML'
baselined_on: '2026-12-22'
archived:
  e01: [e01s01]
unverifiable:
  - id: e02s01
    reason: needs a tool this machine lacks
YAML
set +e; out="$(run_engine 2>&1)"; rc=$?; set -e
[[ $rc -eq 1 ]] || fail "a new done story without evidence must still exit 1, got $rc"
grep -q 'verify-gap: Story e99s01 is marked done' <<<"$out" || fail "the baseline hid e99s01, which it does not list"
grep -q 'verify-gap: Story e01s010 is marked done' <<<"$out" || fail "entry e01s01 hid e01s010"
grep -q 'verify-gap: Story e01s01 is' <<<"$out" && fail "baselined e01s01 still fires"
grep -q 'verify-gap: Story e02s01 is' <<<"$out" && fail "baselined e02s01 still fires"

touch "$TMP/specs/verifications/e99s01-verify.yaml" "$TMP/specs/verifications/e01s010-verify.yaml"
set +e; out="$(run_engine 2>&1)"; rc=$?; set -e
[[ $rc -eq 0 ]] || fail "all gaps baselined or evidenced must exit 0, got $rc"

# A bad baseline stops the check; it never counts as coverage.
expect_rejected() { # $1 = label, $2 = baseline body
  printf '%s\n' "$2" > "$BASELINE"
  set +e; out="$(run_engine 2>&1)"; rc=$?; set -e
  { [[ $rc -ne 0 ]] && grep -q 'verify-gap-baseline.yaml' <<<"$out"; } || fail "$1 is accepted (rc $rc)"
}
expect_rejected "an epic-wide entry" $'baselined_on: "2026-12-22"\narchived:\n  e01: [e01]'
expect_rejected "an unverifiable story without a reason" $'baselined_on: "2026-12-22"\nunverifiable:\n  - id: e02s01'
expect_rejected "a baseline without a date" $'archived:\n  e01: [e01s01]'

if [[ $FAILURES -gt 0 ]]; then
  printf '%s\n' "$out"
  exit 1
fi
echo "PASS: blind-spots reads story status from stories: and honours only listed baseline entries"
