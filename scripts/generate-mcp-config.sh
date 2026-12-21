#!/usr/bin/env bash
# story: e52s03
# generate-mcp-config.sh — project .bigpowers/mcp.profile.yaml to .mcp.json and .pi/mcp-adapter.json (ADR-0010).
# Usage: bash scripts/generate-mcp-config.sh [--check] [--root DIR]
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CHECK=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --check) CHECK=(--check); shift ;;
    --root) ROOT="$2"; shift 2 ;;
    -h|--help) sed -n 2,4p "${BASH_SOURCE[0]}" | sed 's/^# //'; exit 0 ;;
    *) echo "generate-mcp-config.sh: unknown flag: $1" >&2; exit 2 ;;
  esac
done
exec node "$SCRIPT_DIR/lib/generate-mcp-config.js" "$ROOT" ${CHECK[@]+"${CHECK[@]}"}
