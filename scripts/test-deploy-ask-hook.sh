#!/usr/bin/env bash
# story: e86s04
# A production deploy asks before it runs. Claude Code gets the "ask" decision; harnesses without a
# reliable ask get a deny that names the approval route; pi/OMP shows its own confirm dialog.
# Usage: bash scripts/test-deploy-ask-hook.sh [claude|cursor|gemini|pi|omp]   (default: all)
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
HOOK="$REPO_ROOT/hooks/pre-tool-use.sh"
PI_HOOK="$REPO_ROOT/hooks/pre/bash.sh"
unset BIGPOWERS_DEPLOY_APPROVED GIT_GUARDRAILS_MODE

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
# The decision log is written below HOME.
export HOME="$TMP/home"; mkdir -p "$HOME"
LOG="$HOME/.bigpowers/deploy-decisions.jsonl"

pass_count=0
fail_count=0
ok() { echo "  PASS $1"; pass_count=$((pass_count + 1)); }
bad() { echo "  FAIL $1 (exit $CODE: $OUT)"; fail_count=$((fail_count + 1)); }
# check <label> <command...>: passes when the command succeeds
check() { local label="$1"; shift; if "$@"; then ok "$label"; else bad "$label"; fi; }

payload() { jq -nc --arg c "$1" --arg m "${2:-default}" '{tool_name: "Bash", permission_mode: $m, tool_input: {command: $c}}'; }
# run <hook> <command> <permission-mode> [env...]: sets OUT and CODE
run() {
  local hook="$1" cmd="$2" perm="$3"; shift 3
  CODE=0; OUT="$(payload "$cmd" "$perm" | env "$@" bash "$hook" 2>&1)" || CODE=$?
}
has() { case "$OUT" in *"$1"*) return 0 ;; *) return 1 ;; esac; }
is_ask() { [ "$CODE" -eq 0 ] && [ "$(printf '%s' "$OUT" | jq -r '.hookSpecificOutput | .hookEventName + ":" + .permissionDecision' 2>/dev/null)" = "PreToolUse:ask" ]; }
is_exit2() { [ "$CODE" -eq 2 ] && has "production deploy"; }
is_route() { has "BIGPOWERS_DEPLOY_APPROVED=1" && has "own terminal"; }
is_silent() { [ "$CODE" -eq 0 ] && [ -z "$OUT" ]; }
gemini_says() { [ "$CODE" -eq 0 ] && [ "$(printf '%s' "$OUT" | jq -r .decision 2>/dev/null)" = "$1" ]; }
last_log() { [ -f "$LOG" ] && [ "$(tail -n 1 "$LOG" | jq -r "$1")" = "$2" ]; }
no_secret_in_log() { ! grep -q 'tok3n' "$LOG"; }

# A PATH with the tools the hooks need but no node.
NONODE="$TMP/nonode"; mkdir -p "$NONODE"
for t in bash env jq git sed cat head dirname grep tr mktemp cut date; do
  p="$(command -v "$t" || true)"; [ -n "$p" ] && ln -s "$p" "$NONODE/$t"
done

test_claude() {
  echo "-- claude"
  run "$HOOK" "vercel --prod --token tok3n" default
  check "a production deploy returns the ask decision" is_ask
  check "the reason names the rule" has "vercel production deploy"
  check "the ask is logged" last_log .decision ask
  check "the log names the harness" last_log .harness claude
  check "the log leaves the command's arguments out" no_secret_in_log
  run "$HOOK" "npm test && vercel --prod" auto
  check "a chained deploy asks in auto mode" is_ask
  run "$HOOK" "vercel --prod" bypassPermissions
  check "bypassPermissions denies: only a deny is enforced there" is_exit2
  check "that deny names the approval route" is_route
  run "$HOOK" "BIGPOWERS_DEPLOY_APPROVED=1 vercel --prod" default
  check "an inline variable approves nothing" is_ask
  run "$HOOK" "vercel --prod" default BIGPOWERS_DEPLOY_APPROVED=1
  check "a variable in the hook's environment approves" is_silent
  check "the approval is logged" last_log .decision approved
  run "$HOOK" "git push --force && vercel --prod" default
  check "a dangerous git command is denied, not asked" test "$CODE" -eq 2
  run "$HOOK" "vercel deploy" default
  check "a preview deploy runs" is_silent
  run "$HOOK" "npm run build" default
  check "an ordinary command runs" is_silent
  ln -s "$HOOK" "$TMP/linked-hook.sh"
  run "$TMP/linked-hook.sh" "vercel --prod" default
  check "a symlinked install asks too" is_ask
  mkdir -p "$TMP/copy/hooks"; cp "$HOOK" "$TMP/copy/hooks/pre-tool-use.sh"
  run "$TMP/copy/hooks/pre-tool-use.sh" "vercel --prod" default
  check "a hook copied without its package denies the literal deploy" is_exit2
  run "$HOOK" "vercel --prod" default PATH="$NONODE"
  check "without node the literal deploy still asks" is_ask
  run "$HOOK" "npm run build" default PATH="$NONODE"
  check "without node an ordinary command runs" is_silent
  run "$HOOK" "vercel --prod" default HOME=/dev/null
  check "a log that cannot be written does not drop the ask" is_ask
}

test_cursor() {
  echo "-- cursor"
  run "$HOOK" "vercel --prod" default GIT_GUARDRAILS_MODE=cursor
  check "a production deploy is denied" is_exit2
  check "the deny names the approval route" is_route
  check "the deny is logged" last_log .decision deny
  run "$HOOK" "vercel --prod" default GIT_GUARDRAILS_MODE=cursor BIGPOWERS_DEPLOY_APPROVED=1
  check "an approved deploy runs" is_silent
  run "$HOOK" "vercel deploy" default GIT_GUARDRAILS_MODE=cursor
  check "a preview deploy runs" is_silent
}

test_gemini() {
  echo "-- gemini"
  run "$HOOK" "vercel --prod" default GIT_GUARDRAILS_MODE=gemini
  check "a production deploy is one deny verdict" gemini_says deny
  check "the deny names the approval route" is_route
  check "the deny is logged with its harness" last_log '.harness + .decision' geminideny
  run "$HOOK" "vercel --prod" default GIT_GUARDRAILS_MODE=gemini BIGPOWERS_DEPLOY_APPROVED=1
  check "an approved deploy is allowed" gemini_says allow
  run "$HOOK" "vercel deploy" default GIT_GUARDRAILS_MODE=gemini
  check "a preview deploy is allowed" gemini_says allow
}

test_pi() {
  echo "-- pi / OMP shell fallback"
  run "$PI_HOOK" "vercel --prod" default
  check "a production deploy is one block verdict" test "$(printf '%s' "$OUT" | jq -r .decision 2>/dev/null)" = block
  check "the block names the approval route" is_route
  run "$PI_HOOK" "vercel --prod" default BIGPOWERS_DEPLOY_APPROVED=1
  check "an approved deploy runs" is_silent
  run "$PI_HOOK" "vercel deploy" default
  check "a preview deploy runs" is_silent
}

# omp <command> <ui: yes|no|none>: the verdict of the extension's real tool_call handler
omp() {
  CODE=0; OUT="$(CMD="$1" UI="$2" EXT="$REPO_ROOT/extensions/omp-hooks.ts" node --no-warnings --input-type=module -e '
    const events = new Map(); let asked = "";
    const pi = new Proxy({ on: (e, h) => events.set(e, h) }, { get: (t, k) => t[k] ?? (() => {}) });
    (await import(process.env.EXT)).default(pi);
    const { CMD, UI } = process.env;
    const ctx = { hasUI: UI !== "none", ui: { confirm: async (title, text) => { asked = `${title} ${text}`; return UI === "yes"; } } };
    const v = await events.get("tool_call")({ toolName: "bash", input: { command: CMD } }, ctx);
    console.log(JSON.stringify({ block: Boolean(v?.block), reason: v?.reason ?? "", asked }));
  ' 2>&1)" || CODE=$?
}
omp_is() { [ "$CODE" -eq 0 ] && [ "$(printf '%s' "$OUT" | tail -n 1 | jq -r "$1" 2>/dev/null)" = "$2" ]; }

test_omp() {
  echo "-- pi / OMP extension"
  omp "vercel --prod" yes
  check "a confirmed deploy runs" omp_is .block false
  check "the dialog names the rule" has "vercel production deploy"
  check "the approval is logged" last_log '.harness + .decision' ompapproved
  omp "vercel --prod" no
  check "a declined deploy is blocked" omp_is .block true
  check "the refusal is logged" last_log .decision declined
  omp "vercel --prod" none
  check "without a UI the deploy is blocked" omp_is .block true
  check "that block names the approval route" is_route
  omp "vercel deploy" none
  check "a preview deploy runs" omp_is .block false
}

echo "=== production deploys ask (e86s04) ==="
if node "$SCRIPT_DIR/test-deploy-gate.js"; then pass_count=$((pass_count + 1)); else fail_count=$((fail_count + 1)); fi
case "${1:-all}" in
  claude|cursor|gemini|pi|omp) "test_$1" ;;
  all) test_claude; test_cursor; test_gemini; test_pi; test_omp ;;
  *) echo "usage: test-deploy-ask-hook.sh [claude|cursor|gemini|pi|omp]" >&2; exit 64 ;;
esac

echo ""
echo "=== Summary: $pass_count passed, $fail_count failed ==="
[ "$fail_count" -eq 0 ]
