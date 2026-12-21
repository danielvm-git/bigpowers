#!/usr/bin/env bash
# story: e94s04
# The merge rule through every hook envelope: the Claude payload, Gemini JSON, the pi/OMP shell fallback,
# the fallback when node is missing, and the fail-closed paths (no jq, a helper with no verdict, a huge command). The shell and TS verdict table is
# specs/verifications/fixtures/guard-git-normalize.yaml (run by test-guard-git-normalize.js).
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
HOOK="$REPO_ROOT/hooks/pre-tool-use.sh"
PI_HOOK="$REPO_ROOT/hooks/pre/bash.sh"

pass_count=0
fail_count=0
ok() { echo "  PASS $1"; pass_count=$((pass_count + 1)); }
bad() { echo "  FAIL $1 ($2)"; fail_count=$((fail_count + 1)); }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# A PATH with the tools the hooks need but no node.
NONODE="$TMP/nonode"; mkdir -p "$NONODE"
for t in bash env jq git sed cat head dirname grep tr mktemp cut printf; do
  p="$(command -v "$t" || true)"; [ -n "$p" ] && ln -s "$p" "$NONODE/$t"
done

payload() { jq -nc --arg c "$1" '{tool_name: "Bash", tool_input: {command: $c}}'; }

# run <label-for-OUT> <hook> <command> [env...]: sets OUT and CODE
run() {
  local hook="$1" cmd="$2"; shift 2
  CODE=0; OUT="$(payload "$cmd" | env -u GIT_BIGPOWERS_LAND "$@" bash "$hook" 2>&1)" || CODE=$?
}

expect_block() {
  local label="$1" want="$2"
  if [ "$CODE" -eq 2 ] && printf '%s' "$OUT" | grep -q -- "$want"; then ok "$label"; else bad "$label" "exit $CODE, want 2 and '$want': $OUT"; fi
}

expect_allow() {
  if [ "$CODE" -eq 0 ]; then ok "$1"; else bad "$1" "exit $CODE: $OUT"; fi
}

echo "=== merge guard through every envelope (e94s04) ==="

echo "-- Claude Code payload"
run "$HOOK" "gh pr merge 1 --squash"
expect_block "gh pr merge is denied and names the sanctioned script" "scripts/merge-pr.sh"
run "$HOOK" "bash scripts/merge-pr.sh 1"
expect_allow "merge-pr.sh is allowed"
run "$HOOK" "gh pr view 1 --json state"
expect_allow "reading a PR is allowed"
run "$HOOK" "true;gh pr merge 1"
expect_block "a glued separator does not hide the merge" "scripts/merge-pr.sh"
run "$HOOK" "gh pr merge 1" GIT_BIGPOWERS_LAND=1
expect_block "land mode does not unlock a PR merge" "scripts/merge-pr.sh"
run "$HOOK" "GIT_BIGPOWERS_LAND=1 gh pr merge 1"
expect_block "an inline land variable does not unlock a PR merge" "scripts/merge-pr.sh"

echo "-- Gemini JSON"
CODE=0; OUT="$(payload "gh pr merge 1" | env -u GIT_BIGPOWERS_LAND GIT_GUARDRAILS_MODE=gemini bash "$HOOK" 2>&1)" || CODE=$?
if [ "$CODE" -eq 0 ] && printf '%s' "$OUT" | grep -q '"decision": *"deny"' && printf '%s' "$OUT" | grep -q "merge-pr.sh"; then ok "gemini gets a deny JSON that names merge-pr.sh"; else bad "gemini gets a deny JSON that names merge-pr.sh" "exit $CODE: $OUT"; fi

echo "-- pi / OMP shell fallback"
CODE=0; OUT="$(payload "gh pr merge 1" | bash "$PI_HOOK" 2>&1)" || CODE=$?
if printf '%s' "$OUT" | grep -q '"decision":"block"' && printf '%s' "$OUT" | grep -q "merge-pr.sh"; then ok "the pi fallback blocks and names merge-pr.sh"; else bad "the pi fallback blocks and names merge-pr.sh" "exit $CODE: $OUT"; fi
CODE=0; OUT="$(payload "bash scripts/merge-pr.sh 1" | bash "$PI_HOOK" 2>&1)" || CODE=$?
if [ "$CODE" -eq 0 ] && ! printf '%s' "$OUT" | grep -q block; then ok "the pi fallback allows merge-pr.sh"; else bad "the pi fallback allows merge-pr.sh" "exit $CODE: $OUT"; fi

echo "-- node is missing: the literal fallback"
run "$HOOK" "gh pr merge 1" PATH="$NONODE"
expect_block "without node the literal gh pr merge is still denied" "gh pr merge"
run "$HOOK" "bash scripts/merge-pr.sh 1" PATH="$NONODE"
expect_allow "without node merge-pr.sh is still allowed"
CODE=0; OUT="$(payload "gh pr merge 1" | PATH="$NONODE" bash "$PI_HOOK" 2>&1)" || CODE=$?
if printf '%s' "$OUT" | grep -q '"decision":"block"'; then ok "without node the pi fallback blocks the literal too"; else bad "without node the pi fallback blocks the literal too" "exit $CODE: $OUT"; fi

echo "-- the guard fails closed (review round 4)"
# Without jq the payload cannot be read: a shell command is blocked, not allowed unread.
NOJQ="$TMP/nojq"; mkdir -p "$NOJQ"
for t in bash env git sed cat head dirname grep tr mktemp cut printf node; do
  p="$(command -v "$t" || true)"; [ -n "$p" ] && ln -s "$p" "$NOJQ/$t"
done
NOJQ_PAYLOAD='{"tool_name":"Bash","tool_input":{"command":"gh pr merge 1"}}'
CODE=0; OUT="$(printf '%s' "$NOJQ_PAYLOAD" | env -u GIT_BIGPOWERS_LAND PATH="$NOJQ" bash "$HOOK" 2>&1)" || CODE=$?
expect_block "without jq a shell command is denied" "needs jq"
CODE=0; OUT="$(printf '%s' "$NOJQ_PAYLOAD" | PATH="$NOJQ" bash "$PI_HOOK" 2>&1)" || CODE=$?
if printf '%s' "$OUT" | grep -q '"decision":"block"'; then ok "without jq the pi fallback blocks a shell command"; else bad "without jq the pi fallback blocks a shell command" "exit $CODE: $OUT"; fi

# A helper that runs but gives no verdict (a crash) blocks; it does not fall back to the literals.
BROKEN="$TMP/broken"; mkdir -p "$BROKEN/hooks/pre" "$BROKEN/scripts/lib"
cp "$HOOK" "$BROKEN/hooks/pre-tool-use.sh"; cp "$PI_HOOK" "$BROKEN/hooks/pre/bash.sh"
echo 'process.exit(1);' > "$BROKEN/scripts/lib/git-argv.js"
run "$BROKEN/hooks/pre-tool-use.sh" 'g""h pr merge 1'
expect_block "a helper that gives no verdict blocks the command" "no verdict"
CODE=0; OUT="$(payload 'g""h pr merge 1' | bash "$BROKEN/hooks/pre/bash.sh" 2>&1)" || CODE=$?
if printf '%s' "$OUT" | grep -q '"decision":"block"'; then ok "the pi fallback blocks when the helper gives no verdict"; else bad "the pi fallback blocks when the helper gives no verdict" "exit $CODE: $OUT"; fi

# The command reaches the helper on stdin: one too large for an argument is still read, and fast.
BIG="$(node -e 'process.stdout.write(JSON.stringify({tool_name:"Bash",tool_input:{command:"echo "+"a ".repeat(600000)+"; g\"\"h pr merge 5"}}))')"
START=$SECONDS
CODE=0; OUT="$(printf '%s' "$BIG" | env -u GIT_BIGPOWERS_LAND bash "$HOOK" 2>&1)" || CODE=$?
expect_block "a 1.2 MB command is read whole and the merge in it is denied" "merge-pr.sh"
if [ $((SECONDS - START)) -lt 20 ]; then ok "a 1.2 MB command is judged in under 20 s"; else bad "a 1.2 MB command is judged in under 20 s" "$((SECONDS - START)) s"; fi

echo ""
echo "=== Summary: $pass_count passed, $fail_count failed ==="
[ "$fail_count" -eq 0 ]
