#!/usr/bin/env bash
# story: e80s01
# story: e56s07
# The release gate on traceability: build the inputs, run the completeness critic, then decide.
# Usage: bash scripts/run-gate-trace-verify.sh [--self-test]
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

if [[ "${1:-}" == "--self-test" ]]; then
  test -f scripts/lib/completeness-critic.sh
  node scripts/gate-trace.js --self-test
  echo "run-gate-trace-verify: self-test OK"
  exit 0
fi

[[ -f specs/traceability-matrix.json ]] || bash scripts/trace-stories.sh --json
[[ -f specs/blind-spots.json ]] || bash scripts/check-blind-spots.sh 2>/dev/null || true

if [[ ! -f specs/traceability-matrix.json ]]; then
  echo "FAIL: missing specs/traceability-matrix.json"
  exit 1
fi

# A critic BLOCKER overrides any PASS verdict (e45s05).
critic=0
bash scripts/lib/completeness-critic.sh || critic=$?
node scripts/gate-trace.js
[[ "$critic" -eq 0 ]] || { echo "gate-trace: FAIL — the completeness critic reported a BLOCKER"; exit 1; }
