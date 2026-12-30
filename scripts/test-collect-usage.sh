#!/usr/bin/env bash
# story: e96s03
# Tests for scripts/collect-usage.sh with a sample OTLP logs export, ingested and posted.
set -uo pipefail

SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP="$(mktemp -d)"
SERVER=""
trap '[ -z "$SERVER" ] || kill "$SERVER" 2>/dev/null; rm -rf "$TMP"' EXIT
export BIGPOWERS_STORY=e01s01
fails=0

check() { # $1 label, $2 expected, $3 actual
  if [ "$2" = "$3" ]; then echo "  PASS $1"; else echo "  FAIL $1 (expected '$2', got '$3')"; fails=$((fails + 1)); fi
}

record() { # $1 request id, $2 skill, $3 cost, $4 input tokens
  printf '{"attributes":[{"key":"event.name","value":{"stringValue":"api_request"}},{"key":"request_id","value":{"stringValue":"%s"}},{"key":"skill.name","value":{"stringValue":"%s"}},{"key":"cost_usd","value":{"doubleValue":%s}},{"key":"input_tokens","value":{"intValue":"%s"}},{"key":"user.email","value":{"stringValue":"secret@example.com"}},{"key":"prompt","value":{"stringValue":"secret prompt"}}]}' "$1" "$2" "$3" "$4"
}
other='{"attributes":[{"key":"event.name","value":{"stringValue":"user_prompt"}},{"key":"prompt","value":{"stringValue":"secret prompt"}}]}'
printf '{"resourceLogs":[{"scopeLogs":[{"logRecords":[%s,%s,%s]}]}]}' \
  "$(record r1 develop-tdd 0.25 100)" "$(record r2 plan-work 0.5 40)" "$other" > "$TMP/export.json"

F="$TMP/usage.jsonl"
usage() { bash "$SCRIPTS/collect-usage.sh" "$@" --file "$F"; }
row() { usage report ${2:+--story "$2"} | grep "^$1" | tr '\t' ' '; }

check "a story with no telemetry" "e01s01: not measured" "$(usage report --story e01s01)"
usage ingest --export "$TMP/export.json" >/dev/null
usage ingest --export "$TMP/export.json" >/dev/null
check "a resent batch is stored once" 2 "$(wc -l < "$F" | tr -d ' ')"
check "no prompt or account data is stored" 0 "$(grep -c secret "$F")"
check "totals per story" "e01s01 0.7500 140 not measured not measured not measured" "$(row e01s01)"
check "totals per skill" "develop-tdd 0.2500 100 not measured not measured not measured" "$(row develop-tdd)"

F="$TMP/posted.jsonl"
bash "$SCRIPTS/collect-usage.sh" serve --port 0 --file "$F" > "$TMP/serve.log" 2>&1 &
SERVER=$!
for _ in $(seq 1 50); do grep -q listening "$TMP/serve.log" && break; sleep 0.1; done
port="$(sed -n 's/.*127\.0\.0\.1:\([0-9]*\).*/\1/p' "$TMP/serve.log")"
check "the receiver accepts an export" 200 \
  "$(curl -s --noproxy 127.0.0.1 -o /dev/null -w '%{http_code}' -H 'content-type: application/json' --data-binary "@$TMP/export.json" "http://127.0.0.1:$port/v1/logs")"
check "and stores it under the active story" 2 "$(grep -c '"story":"e01s01"' "$F")"
check "env is opt-in and local" 1 "$(bash "$SCRIPTS/collect-usage.sh" env | grep -c 'ENDPOINT=http://127.0.0.1:4318/v1/logs')"

[ "$fails" -eq 0 ] && { echo "collect-usage: all tests passed"; exit 0; }
echo "collect-usage: $fails failed"; exit 1
