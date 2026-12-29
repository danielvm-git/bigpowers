#!/usr/bin/env bash
# story: e96s03
# collect-usage.sh — cost and tokens per story and per skill, from Claude Code telemetry.
# Opt in: nothing is collected until you export the variables `env` prints.
#
# Usage:
#   collect-usage.sh serve  [--port 4318] [--file F]   # local receiver, loopback only
#   collect-usage.sh env    [port]                     # eval "$(... env)" before `claude`
#   collect-usage.sh report [--story eNNsNN] [--file F]
#   collect-usage.sh ingest --export <otlp-logs.json> [--file F]
#
# Start `serve` from the repository: each request is filed under the story active then
# (see add-story-trailer.sh --story). Hosts other than Claude Code show `not measured`.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

case "${1:-}" in
  env)
    cat <<ENV
export CLAUDE_CODE_ENABLE_TELEMETRY=1
export OTEL_LOGS_EXPORTER=otlp
export OTEL_EXPORTER_OTLP_LOGS_PROTOCOL=http/json
export OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=http://127.0.0.1:${2:-4318}/v1/logs
ENV
    ;;
  serve | report | ingest) exec node "$HERE/lib/collect-usage.js" "$@" ;;
  *) sed -n '3,14p' "${BASH_SOURCE[0]}" >&2; exit 64 ;;
esac
