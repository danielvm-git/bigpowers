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

# The policy may ignore a file only if CI's drift gate would catch a hand edit. The gate runs
# sync-skills.sh and diffs the paths listed in the workflow, so every ignore glob must sit under
# one of them, and the paths sync does not regenerate must not be ignored.
drift_list_test() {
  echo "=== Ignore list stays inside what CI verifies (e94s01) ==="
  local wf="$REPO_ROOT/.github/workflows/test-build-release.yml" drift globs g prefix covered d
  drift="$(awk '/git diff --exit-code/{f=1;next} f{last=/\|\| \{/; gsub(/\|\| \{|[ \\]/,""); if($0!="")print; if(last)exit}' "$wf")"
  [ -n "$drift" ] || { bad "read the drift paths from the workflow" "empty"; return; }
  globs="$(node -e "const y=require('$REPO_ROOT/node_modules/js-yaml');console.log(y.load(require('fs').readFileSync('$CONFIG','utf8')).ignore.join('\n'))")"
  while IFS= read -r g; do
    [ -n "$g" ] || continue
    prefix="${g%%\**}"; prefix="${prefix%/}"
    covered=no
    for d in $drift; do case "$prefix" in "$d"|"$d"/*) covered=yes ;; esac; done
    if [ "$covered" = yes ]; then ok "ignore glob is under a drift path: $g"; else bad "ignore glob is under a drift path: $g" "CI does not diff it"; fi
  done <<< "$globs"
  for g in .gemini/extensions/bigpowers/hooks/run-hook.cmd README.md website/src/content/docs/skills/x.mdx; do
    run_files "$g"
    if [ "$(printf '%s' "$OUT" | jq -r '.ignored|length' 2>/dev/null)" = "0" ]; then ok "not ignored: $g"; else bad "not ignored: $g" "$OUT"; fi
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
expect_tier "the site alone is medium" medium $'website/src/pages/x.astro\n'
# Owner decisions on PR 275: a skill is agent instruction, and the doctrine files govern every agent.
expect_tier "an ordinary skill is high" high $'skills/plan-work/SKILL.md\n'
expect_tier "a skill reference file is high" high $'skills/plan-work/REFERENCE.md\n'
expect_tier "docs/PRINCIPLES.md is high" high $'docs/PRINCIPLES.md\n'
expect_tier "a reference doc is high" high $'docs/references/merge-by-risk.md\n'
expect_tier "an ADR is high" high $'specs/adr/0008-merge-authority-follows-path-risk.md\n'
expect_tier "constitution.md is high" high $'constitution.md\n'
expect_tier "other docs stay low" low $'docs/guides/setup.md\n'
# A case-insensitive file system (macOS) serves claude.md as CLAUDE.md.
expect_tier "claude.md in any case is high" high $'docs/claude.md\n'
expect_tier "Agents.md in any case is high" high $'specs/Agents.md\n'
expect_tier "gemini.MD in any case is high" high $'notes/gemini.MD\n'
expect_tier "Claude.local.md in any case is high" high $'Claude.local.md\n'
expect_tier "a name that only contains claude stays low" low $'docs/claude-notes.md\n'
# ignore_case must be a boolean: a typo must not silently make a rule case-sensitive.
if node -e "
  const { compilePolicy } = require('$REPO_ROOT/scripts/lib/classify-pr-risk.js');
  try { compilePolicy('default: high\nrules:\n  - {tier: high, ignore_case: \"yes\", paths: [CLAUDE.md]}\n'); process.exit(1); }
  catch (e) { process.exit(/ignore_case/.test(e.message) ? 0 : 1); }"; then
  ok "a policy with a non-boolean ignore_case is refused"
else
  bad "a policy with a non-boolean ignore_case is refused" "compilePolicy accepted it"
fi
# review round 1 (PR 275): CI and gate code, and what the guard is tested against, must not be medium or low
for f in scripts/lib/git-argv.js scripts/omp-guard-probe.ts scripts/test-guard-git-normalize.js scripts/test-merge-pr.sh \
         scripts/trace-stories.sh scripts/lib/plan-consistency-check.sh scripts/check-skill-links.js scripts/golden-g12-status-consistency.sh \
         tests/test-assert-epic-gate.sh specs/verifications/fixtures/guard-git-normalize.yaml \
         specs/verifications/features/x.feature specs/verifications/steps/x.sh; do
  expect_tier "gate code or its inputs are high: $f" high "$f"$'\n'
done
expect_tier "an audit report is still low" low $'specs/verifications/AUDIT-e94-e94s01.md\n'
expect_tier "a stray file under the cursor rules is not ignored" high $'.cursor/rules/foo.sh\n'
expect_tier "a pi extension is not ignored" high $'.pi/extensions/x.ts\n'
expect_tier "a generated cursor rule is still ignored" low $'.cursor/rules/plan-work.mdc\n'
expect_tier "a gate skill is high, not medium" high $'skills/guard-git/SKILL.md\n'
expect_tier "a workflow note stays high, not low" high $'.github/workflows/notes.md\n'
expect_tier "an instruction file is high" high $'CLAUDE.md\n'
expect_tier "the policy file is high" high $'specs/risk-paths.yaml\n'
expect_tier "specs state is low" low $'specs/state.yaml\n'
expect_tier "docs plus one guard is high" high $'docs/x.md\nhooks/a.sh\n'
expect_tier "a generated-only change is low" low $'.cursor/rules/a.mdc\n.pi/skills/x/SKILL.md\nskills-lock.json\n'
if [ "$(printf '%s' "$OUT" | jq -r '.ignored|length')" = "3" ]; then ok "generated files are listed as ignored"; else bad "generated files are listed as ignored" "$OUT"; fi
expect_tier "generated files that CI does not diff are medium" medium $'.windsurf/rules/a.md\n'
expect_tier "website docs are not regenerated by sync, so medium" medium $'website/src/content/docs/skills/x.mdx\n'
expect_tier "the Gemini extension hooks are hand-written, so high" high $'.gemini/extensions/bigpowers/hooks/run-hook.cmd\n'
expect_tier "README is documentation, so low" low $'README.md\n'
# Review round 2 (PR 275): nested instruction files, agent rule trees, exact ignore shapes, site supply chain.
for f in docs/CLAUDE.md specs/AGENTS.md website/CLAUDE.md .gemini/extensions/bigpowers/GEMINI.md .cursor/rules/evil.md \
  .gemini/extensions/bigpowers/commands/merge.toml .gemini/extensions/bigpowers/skills/x/run.sh \
  website/package.json website/package-lock.json; do
  expect_tier "an agent instruction or supply-chain file is high: $f" high "$f"$'\n'
done
# Review round 3: a gate's waiver list, more instruction files, and the pi and agents trees.
for f in specs/verifications/waivers.yaml specs/verifications/verify-gap-baseline.yaml CLAUDE.local.md docs/CLAUDE.local.md .pi/SYSTEM.md .pi/APPEND_SYSTEM.md \
  .agents/skills/x/SKILL.md .pi/skills/evil.md; do
  expect_tier "a gate input or agent instruction file is high: $f" high "$f"$'\n'
done
expect_tier "a generated pi skill is still ignored" low $'.pi/skills/plan-work/SKILL.md\n'
expect_tier "a generated Gemini prompt is still ignored" low $'.gemini/extensions/bigpowers/commands/prompts/plan-work.md\n'
expect_tier "a generated Gemini skill is still ignored" low $'.gemini/extensions/bigpowers/skills/plan-work/SKILL.md\n'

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

# land-branch reads the policy from a base ref while its working tree may be on another branch
# (BUG-class: a missing working file must not turn every verdict into classify_error).
( cd "$REPO" && git checkout -q -- specs/risk-paths.yaml && git rm -q -f specs/risk-paths.yaml )
CODE=0
OUT="$(cd "$REPO" && printf 'docs/y.md\n' | bash "$CLASSIFY" --files-from - --config "$REPO/specs/risk-paths.yaml" --policy-ref HEAD 2>&1)" || CODE=$?
if [ "$CODE" -eq 0 ] && [ "$(printf '%s' "$OUT" | jq -r .tier 2>/dev/null)" = "low" ]; then ok "--policy-ref reads the base policy when the working tree has no policy file"; else bad "--policy-ref reads the base policy when the working tree has no policy file" "exit $CODE: $OUT"; fi

echo "-- output shape"
run_files $'docs/x.md\n'
if printf '%s' "$OUT" | jq -e 'has("tier") and has("reasons") and has("ignored") and has("truncated")' >/dev/null 2>&1; then ok "JSON has tier, reasons, ignored and truncated"; else bad "JSON shape" "$OUT"; fi

drift_list_test

echo ""
echo "=== Summary: $pass_count passed, $fail_count failed ==="
[ "$fail_count" -eq 0 ]
