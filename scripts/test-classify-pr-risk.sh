#!/usr/bin/env bash
# story: e94s01
# Tests for scripts/classify-pr-risk.sh: the merge tier comes from changed paths and fails closed.
# Usage: test-classify-pr-risk.sh [--drift-list]
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CLASSIFY="$REPO_ROOT/scripts/classify-pr-risk.sh"
CONFIG="$REPO_ROOT/specs/risk-paths.yaml"

pass_count=0
fail_count=0
OUT=""
CODE=0

ok() { echo "  PASS $1"; pass_count=$((pass_count + 1)); }
bad() { echo "  FAIL $1 ($2)"; fail_count=$((fail_count + 1)); }

# run_files <input> [classifier args...]: sets OUT and CODE
run_files() {
  local input="$1"; shift
  CODE=0
  OUT="$(printf '%s' "$input" | bash "$CLASSIFY" --files-from - "$@" 2>&1)" || CODE=$?
}

expect_tier() {
  local label="$1" want="$2" input="$3"; shift 3
  run_files "$input" "$@"
  local got
  got="$(printf '%s' "$OUT" | jq -r .tier 2>/dev/null)"
  if [ "$got" = "$want" ]; then ok "$label"; else bad "$label" "want $want, got '$got': $OUT"; fi
}

expect_reason() {
  local label="$1" rule="$2"
  if printf '%s' "$OUT" | jq -e --arg r "$rule" '[.reasons[].rule]|index($r)' >/dev/null 2>&1; then
    ok "$label"
  else
    bad "$label" "no reason '$rule': $OUT"
  fi
}

drift_list_test() {
  echo "=== Ignore list covers the CI drift diff (e94s01) ==="
  local wf="$REPO_ROOT/.github/workflows/test-build-release.yml" paths p probe
  paths="$(awk '/git diff --exit-code/{f=1;next} f&&/\|\| \{/{exit} f{gsub(/[ \\]/,""); if($0!="")print}' "$wf")"
  [ -n "$paths" ] || { bad "read the drift paths from the workflow" "empty"; return; }
  for p in $paths; do
    probe="$p"
    [ -d "$REPO_ROOT/$p" ] && probe="$p/probe.txt"
    run_files "$probe"
    if [ "$(printf '%s' "$OUT" | jq -r '.ignored|length' 2>/dev/null)" = "1" ]; then
      ok "ignored: $p"
    else
      bad "ignored: $p" "$OUT"
    fi
  done
}

if [ "${1:-}" = "--drift-list" ]; then
  drift_list_test
  echo ""; echo "=== Summary: $pass_count passed, $fail_count failed ==="
  [ "$fail_count" -eq 0 ]; exit $?
fi

echo "=== Classify PR risk (e94s01) ==="

expect_tier "hooks/ is high" high $'hooks/pre-tool-use.sh\n'
run_files $'hooks/pre-tool-use.sh\n'
expect_reason "high names the file's rule" "hooks"
expect_tier "docs only is low" low $'docs/x.md\n'
expect_tier "an unknown path is high" high $'brand/new/path.txt\n'
expect_tier "skills plus tests is medium" medium $'skills/plan-work/SKILL.md\nscripts/test-foo.sh\n'
expect_tier "a gate skill is high, not medium" high $'skills/guard-git/SKILL.md\n'
expect_tier "a workflow note stays high, not low" high $'.github/workflows/notes.md\n'
expect_tier "an instruction file is high" high $'CLAUDE.md\n'
expect_tier "the policy file is high" high $'specs/risk-paths.yaml\n'
expect_tier "specs state is low" low $'specs/state.yaml\n'
expect_tier "docs plus one guard is high" high $'docs/x.md\nhooks/a.sh\n'
expect_tier "a generated-only change is low" low $'.cursor/rules/a.mdc\nwebsite/src/content/docs/skills/x.mdx\n'
if [ "$(printf '%s' "$OUT" | jq -r '.ignored|length')" = "2" ]; then ok "generated files are listed as ignored"; else bad "generated files are listed as ignored" "$OUT"; fi
expect_tier "generated files that CI does not diff are medium" medium $'.windsurf/rules/a.md\n'

echo "-- fail closed"
expect_tier "an empty list is high" high ""
expect_reason "empty list says no_files" "no_files"
expect_tier "a parent path is high" high $'../etc/x\n'
expect_reason "parent path says unnormalized_path" "unnormalized_path"
expect_tier "an absolute path is high" high $'/etc/x\n'
CODE=0
OUT="$(printf 'docs/a\nb.md\0' | bash "$CLASSIFY" --files-from - --null 2>&1)" || CODE=$?
if [ "$(printf '%s' "$OUT" | jq -r .tier 2>/dev/null)" = "high" ]; then ok "a name with a newline is high"; else bad "a name with a newline is high" "$OUT"; fi
expect_tier "a list at the cap is high" high $'docs/a.md\ndocs/b.md\ndocs/c.md\n' --max-files 3
if printf '%s' "$OUT" | jq -e '.truncated==true' >/dev/null 2>&1; then ok "the cap sets truncated"; else bad "the cap sets truncated" "$OUT"; fi

run_files $'docs/x.md\n' --config /nonexistent/risk-paths.yaml
if [ "$CODE" -eq 1 ] && [ "$(printf '%s' "$OUT" | jq -r .tier 2>/dev/null)" = "high" ]; then ok "a missing policy is high and exits 1"; else bad "a missing policy is high and exits 1" "exit $CODE: $OUT"; fi
expect_reason "missing policy says classify_error" "classify_error"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
printf 'version: 1\ndefault: low\nrules: []\nignore: []\n' > "$TMP/loose.yaml"
run_files $'docs/x.md\n' --config "$TMP/loose.yaml"
if [ "$CODE" -eq 1 ] && printf '%s' "$OUT" | jq -e '.tier=="high"' >/dev/null 2>&1; then ok "a policy whose default is not high is refused"; else bad "a policy whose default is not high is refused" "exit $CODE: $OUT"; fi

echo "-- git ranges and policy ref"
REPO="$TMP/repo"
mkdir -p "$REPO/hooks" "$REPO/docs" "$REPO/specs"
(
  cd "$REPO" && git init -q -b main && git config user.email t@t && git config user.name t
  cp "$CONFIG" specs/risk-paths.yaml
  echo a > hooks/x.sh && git add . && git commit -q -m base
  git mv hooks/x.sh docs/x.md && git commit -q -m "move out of a guarded path"
)
CODE=0
OUT="$(cd "$REPO" && bash "$CLASSIFY" --config "$CONFIG" --range HEAD~1..HEAD 2>&1)" || CODE=$?
if [ "$(printf '%s' "$OUT" | jq -r .tier 2>/dev/null)" = "high" ]; then ok "a rename out of hooks/ is high"; else bad "a rename out of hooks/ is high" "$OUT"; fi

(
  cd "$REPO"
  node -e "
    const fs=require('fs'),y=require('$REPO_ROOT/node_modules/js-yaml');
    const c=y.load(fs.readFileSync('specs/risk-paths.yaml','utf8'));
    c.rules=[{tier:'low',paths:['hooks/**']},...c.rules];
    fs.writeFileSync('specs/risk-paths.yaml',y.dump(c));"
)
run_in_repo() { CODE=0; OUT="$(cd "$REPO" && printf 'hooks/y.sh\n' | bash "$CLASSIFY" --files-from - "$@" 2>&1)" || CODE=$?; }
run_in_repo --config "$REPO/specs/risk-paths.yaml"
if [ "$(printf '%s' "$OUT" | jq -r .tier 2>/dev/null)" = "low" ]; then ok "the loosened working policy lowers the tier"; else bad "the loosened working policy lowers the tier" "$OUT"; fi
run_in_repo --config "$REPO/specs/risk-paths.yaml" --policy-ref HEAD
if [ "$(printf '%s' "$OUT" | jq -r .tier 2>/dev/null)" = "high" ]; then ok "--policy-ref keeps the committed policy in charge"; else bad "--policy-ref keeps the committed policy in charge" "$OUT"; fi

echo "-- output shape"
run_files $'docs/x.md\n'
if printf '%s' "$OUT" | jq -e 'has("tier") and has("reasons") and has("ignored") and has("truncated")' >/dev/null 2>&1; then ok "JSON has tier, reasons, ignored and truncated"; else bad "JSON shape" "$OUT"; fi

drift_list_test

echo ""
echo "=== Summary: $pass_count passed, $fail_count failed ==="
[ "$fail_count" -eq 0 ]
