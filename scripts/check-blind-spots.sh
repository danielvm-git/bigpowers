#!/usr/bin/env bash
# story: e38s04
# story: e95s02
# check-blind-spots.sh — TEA-inspired heuristic blind-spot detector.
# Thin bash wrapper — the detection engine lives in scripts/lib/blind-spots.js (Node).
# Reads execution-status.yaml + traceability-matrix.json, runs 7 structural
# quality checks, and emits specs/blind-spots.json.
# Also detects SC- scenario gaps (sc-gap).
#
# Checks: verify-gap, test-gap, epic-orphan, stale-tag, double-tag, bootstrap-testless, sc-gap.
# verify-gap skips the exact story ids in specs/verifications/verify-gap-baseline.yaml.
# Severities: HIGH / MEDIUM / LOW. Exit 1 on HIGH findings.

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/skill-common.sh"
resolve_repo_root


BLIND_SPOTS_JSON="$REPO_ROOT/specs/blind-spots.json"
EXEC_STATUS="$REPO_ROOT/specs/execution-status.yaml"
MATRIX_JSON="$REPO_ROOT/specs/traceability-matrix.json"
VERIFICATIONS_DIR="$REPO_ROOT/specs/verifications"
EPICS_DIR="$REPO_ROOT/specs/epics"

GATE=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --gate) GATE=1; shift ;;
    --help|-h)
      cat <<'USAGE'
Usage: check-blind-spots.sh [flags]

Run 7 heuristic blind-spot checks on the codebase.

Flags:
  --gate   CI mode: build a fresh traceability matrix, print HIGH findings only and
           leave specs/ untouched.
  --help   Print this message and exit.

Checks: verify-gap, test-gap, epic-orphan, stale-tag, double-tag, bootstrap-testless, sc-gap.
Output: specs/blind-spots.json
Exit: 0 = no HIGH findings, 1 = HIGH findings or input files missing.
USAGE
      exit 0
      ;;
    *)
      echo "check-blind-spots.sh: unknown flag: $1" >&2
      echo "Try --help for usage." >&2
      exit 1
      ;;
  esac
done

if [[ ! -f "$EXEC_STATUS" ]]; then
  echo "check-blind-spots.sh: execution-status.yaml: not found at $EXEC_STATUS" >&2
  exit 1
fi

LIB_DIR="$(dirname "${BASH_SOURCE[0]}")/lib"

# The committed matrix can be older or newer than the checkout, so the gate traces its own.
if [[ "$GATE" -eq 1 ]]; then
  WORK="$(mktemp -d)"
  trap 'rm -rf "$WORK"' EXIT
  MATRIX_JSON="$WORK/traceability-matrix.json"
  BLIND_SPOTS_JSON="$WORK/blind-spots.json"
  node "$LIB_DIR/trace-stories.js" "$REPO_ROOT" "$MATRIX_JSON" "$WORK/TRACEABILITY.md" "$WORK/wiki" 0 json >/dev/null
  rc=0
  out="$(node "$LIB_DIR/blind-spots.js" "$REPO_ROOT" "$BLIND_SPOTS_JSON" "$EXEC_STATUS" "$MATRIX_JSON" \
    "$VERIFICATIONS_DIR" "$EPICS_DIR" 2>&1)" || rc=$?
  # HIGH lines, the summary and any error: a CI log keeps only the last lines of a failed gate.
  grep -vE '^  \[(MEDIUM|LOW)\]|review specs/' <<<"$out" || true
  exit "$rc"
fi

exec node "$LIB_DIR/blind-spots.js" \
  "$REPO_ROOT" "$BLIND_SPOTS_JSON" "$EXEC_STATUS" "$MATRIX_JSON" "$VERIFICATIONS_DIR" "$EPICS_DIR"
