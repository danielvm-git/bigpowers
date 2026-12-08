#!/usr/bin/env bash
# test-trace-matrix-size.sh — recurrence guard for BUG-2026-07-06-gate-trace-matrix-oversized
#
# Asserts the trace engine (trace-stories.js) and its modules stay under the 300-line cap.
#
# Usage: bash scripts/test-trace-matrix-size.sh

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/skill-common.sh"
resolve_repo_root

RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'

CAP=300
FAILURES=0

trace_size_pass() { echo -e "${GREEN}PASS${NC} $1"; }
trace_size_fail() { echo -e "${RED}FAIL${NC} $1"; FAILURES=$((FAILURES + 1)); }

check_lines() {
  local file="$1"
  local lines
  lines=$(wc -l < "$REPO_ROOT/$file" | tr -d ' ')
  if [[ "$lines" -le "$CAP" ]]; then
    trace_size_pass "$file: $lines lines (≤ $CAP)"
  else
    trace_size_fail "$file: $lines lines (exceeds $CAP)"
  fi
}

for f in \
  scripts/lib/trace-stories.js \
  scripts/lib/trace-render.js \
  scripts/lib/py-compat.js \
  scripts/lib/blind-spots.js
do
  check_lines "$f"
done

if [[ "$FAILURES" -gt 0 ]]; then
  echo "test-trace-matrix-size.sh: $FAILURES failure(s)" >&2
  exit 1
fi

exit 0
