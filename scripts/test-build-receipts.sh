#!/usr/bin/env bash
# story: e96s05
# Tests for the metrics section of scripts/build-receipts.sh, on a fixture ledger.
set -uo pipefail

SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
fails=0

check() { # $1 label, $2 expected, $3 actual
  if [ "$2" = "$3" ]; then echo "  PASS $1"; else echo "  FAIL $1 (expected '$2', got '$3')"; fails=$((fails + 1)); fi
}

build() { # builds in the fixture repo, then prints the python expression over the metrics section
  (cd "$TMP/repo" && RECEIPTS_OUT="$TMP/out.json" RECEIPTS_MERGE_LEDGER="$TMP/merge.jsonl" \
    bash "$SCRIPTS/build-receipts.sh" >/dev/null 2>&1) || { echo "build failed"; return; }
  python3 -c "import json; m=json.load(open('$TMP/out.json'))['metrics']; v=m.get('value', {}); print($1)"
}

git init -q "$TMP/repo"
mkdir -p "$TMP/repo/specs/metrics"
cat > "$TMP/repo/specs/metrics/cycle-times.yaml" <<'YAML'
stories:
- {id: e01s01, bcps: 3, cycle_minutes: 120, end: '2026-01-01T00:00:00Z', source: measured}
- {id: e01s02, bcps: 8, cycle_minutes: 600, end: '2026-01-01T00:00:00Z', source: backfilled}
- {id: e01s03, bcps: 5, cycle_minutes: 600, end: '2026-01-01T00:00:00Z'}
YAML
: > "$TMP/merge.jsonl"

check "backfilled and unsourced rows are not used" "1 3 2.0" \
  "$(build "v['story_count'], v['total_bcps'], v['total_effort_hours']")"
check "the count left out is shown" 2 "$(build "m['excluded_rows']")"
check "what is left is measured" measured "$(build "m['source']")"

echo '{"story":"e02s01","pr":7,"merged_at":"2026-01-02T00:00:00Z","lead_time_minutes":90,"rework_commits":null,"gate_failures":{"sync":2},"source":"measured"}' > "$TMP/merge.jsonl"
check "merge rows are counted" "2 90 2" \
  "$(build "v['story_count'], v['merged']['median_lead_time_minutes'], v['merged']['gate_failures']")"
check "unmeasured rework stays empty" None "$(build "v['merged']['rework_commits']")"

printf 'stories:\n- {id: e01s02, source: backfilled}\n' > "$TMP/repo/specs/metrics/cycle-times.yaml"
: > "$TMP/merge.jsonl"
check "nothing usable reads as absent, with the count" "absent 1 False" \
  "$(build "m['source'], m['excluded_rows'], 'value' in m")"

[ "$fails" -eq 0 ] && { echo "build-receipts: all tests passed"; exit 0; }
echo "build-receipts: $fails failed"; exit 1
