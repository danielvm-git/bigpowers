#!/usr/bin/env bash
# story: e94s03
# BUG-2026-12-20-wait-for-ci-fail-open: only a run that succeeded may make a commit green.
# A fake `gh` serves the run list, so no network is used.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WAIT="$SCRIPT_DIR/wait-for-ci.sh"

pass_count=0
fail_count=0
ok() { echo "  PASS $1"; pass_count=$((pass_count + 1)); }
bad() { echo "  FAIL $1 ($2)"; fail_count=$((fail_count + 1)); }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin"

cat > "$TMP/bin/gh" <<'SHIM'
#!/usr/bin/env bash
case "$1 $2" in
  "auth status") exit 0 ;;
  "repo view") echo "o/r" ;;
  "run list") cat "$RUNS" ;;
  *) exit 1 ;;
esac
SHIM
chmod +x "$TMP/bin/gh"

SHA="abc1234"

# run_case <label> <want-exit> <run>...  where each run is status:conclusion[:sha]
run_case() {
  local label="$1" want="$2"; shift 2
  local json="[" first=1 r status concl sha
  for r in "$@"; do
    IFS=: read -r status concl sha <<<"$r"
    [ $first -eq 1 ] || json="$json,"; first=0
    json="$json{\"workflowName\":\"w\",\"status\":\"$status\",\"conclusion\":\"$concl\",\"headSha\":\"${sha:-$SHA}\",\"databaseId\":1,\"displayTitle\":\"t\"}"
  done
  printf '%s]\n' "$json" > "$TMP/runs.json"
  local out code=0
  out="$(PATH="$TMP/bin:$PATH" RUNS="$TMP/runs.json" bash "$WAIT" --timeout 2 --interval 1 --commit "$SHA" --branch x 2>&1)" || code=$?
  if [ "$code" -eq "$want" ]; then ok "$label"; else bad "$label" "exit $code, want $want: $(printf '%s' "$out" | tail -2 | tr '\n' ' ')"; fi
  LAST_OUT="$out"
}

echo "=== wait-for-ci (BUG-2026-12-20-wait-for-ci-fail-open) ==="
echo "-- green"
run_case "all runs succeeded" 0 completed:success completed:success
run_case "success plus skipped" 0 completed:success completed:skipped
run_case "success plus neutral" 0 completed:success completed:neutral

echo "-- not green"
run_case "every run cancelled" 1 completed:cancelled completed:cancelled
run_case "every run timed out" 1 completed:timed_out
run_case "success plus one cancelled" 1 completed:success completed:cancelled
run_case "startup failure" 1 completed:startup_failure completed:success
run_case "action required" 1 completed:action_required completed:success
run_case "only skipped runs (no success)" 1 completed:skipped
run_case "a failed run" 1 completed:success completed:failure
run_case "a run of another commit does not make this one green" 1 completed:success:other completed:cancelled

echo "-- waiting"
run_case "a run that never finishes times out" 2 in_progress: completed:success
run_case "no run for the commit times out" 2 completed:success:other

if printf '%s' "$LAST_OUT" | grep -qi "passed"; then bad "a timeout never says passed" "$LAST_OUT"; else ok "a timeout never says passed"; fi

echo ""
echo "=== Summary: $pass_count passed, $fail_count failed ==="
[ "$fail_count" -eq 0 ]
