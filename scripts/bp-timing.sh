#!/usr/bin/env bash
# story: BUG-2026-12-08-tier1-scripts-need-python
# bp-timing.sh — Record skill invocation timings for stocktake effectiveness analysis.
# Usage: bash scripts/bp-timing.sh start <skill-name>
#        bash scripts/bp-timing.sh end <skill-name>
# Requires: node (YAML-safe state updates via scripts/lib/bp-yaml.js)
set -euo pipefail

STATE_YAML="specs/state.yaml"
BP_YAML="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/bp-yaml.js"

print_usage() {
  echo "Usage: $0 start|end <skill-name>" >&2
  exit 1
}

[ $# -ne 2 ] && print_usage

ACTION="$1"
SKILL="$2"
KEY="metrics.skill_timings.$SKILL"
bp_yaml() { node "$BP_YAML" "$@"; }

timing_start() {
  local stamp
  stamp=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
  if bp_yaml has "$STATE_YAML" "$KEY" 2>/dev/null; then
    bp_yaml set "$STATE_YAML" "$KEY._start" "$stamp"
  else
    bp_yaml set "$STATE_YAML" "$KEY.calls" 0 "$KEY.total_seconds" 0 \
      "$KEY.avg_seconds" 0 "$KEY._start" "$stamp"
  fi
}

timing_end() {
  local started calls total next
  started=$(bp_yaml get "$STATE_YAML" "$KEY._start" 2>/dev/null) || return 0
  calls=$(bp_yaml get "$STATE_YAML" "$KEY.calls" 2>/dev/null || echo 0)
  total=$(bp_yaml get "$STATE_YAML" "$KEY.total_seconds" 2>/dev/null || echo 0)
  # prints: <calls> <total_seconds> <avg_seconds>
  next=$(node -e '
    const [started, calls, total] = process.argv.slice(1);
    const elapsed = Math.max(0, (Date.now() - Date.parse(started)) / 1000);
    const n = (Number(calls) || 0) + 1;
    const t = (Number(total) || 0) + Math.round(elapsed);
    console.log(n, t, Math.round((t / n) * 10) / 10);
  ' "$started" "$calls" "$total")
  set -- $next
  bp_yaml set "$STATE_YAML" "$KEY.calls" "$1" "$KEY.total_seconds" "$2" "$KEY.avg_seconds" "$3"
  bp_yaml delete "$STATE_YAML" "$KEY._start"
}

case "$ACTION" in
  start) timing_start 2>/dev/null || echo "WARN: timing start failed" >&2 ;;
  end) timing_end 2>/dev/null || echo "WARN: timing end failed" >&2 ;;
  *) print_usage ;;
esac
