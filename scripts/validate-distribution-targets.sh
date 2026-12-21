#!/usr/bin/env bash
# story: e90s03
# validate-distribution-targets.sh — one owner and one path per host in distribution-targets.yaml (GH #214).
# Usage: bash scripts/validate-distribution-targets.sh [--manifest FILE] [--no-installer-check]
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MANIFEST="$REPO_ROOT/distribution-targets.yaml"
EXTRA=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --manifest) MANIFEST="$2"; shift 2 ;;
    --no-installer-check) EXTRA+=(--no-installer-check); shift ;;
    -h|--help) sed -n 2,4p "${BASH_SOURCE[0]}" | sed 's/^# //'; exit 0 ;;
    *) echo "validate-distribution-targets.sh: unknown flag: $1" >&2; exit 2 ;;
  esac
done
[[ -f "$MANIFEST" ]] || { echo "FAIL: manifest not found: $MANIFEST" >&2; exit 1; }
exec node "$REPO_ROOT/scripts/lib/distribution-targets.js" "$REPO_ROOT" "$MANIFEST" ${EXTRA[@]+"${EXTRA[@]}"}
