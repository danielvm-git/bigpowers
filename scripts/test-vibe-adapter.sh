#!/usr/bin/env bash
# story: e100s01
# test-vibe-adapter.sh — the vibe adapter emits Vibe-native SKILL.md frontmatter.
#
# Vibe skill schema (vibe:skill-creator): name matches ^[a-z0-9]+(-[a-z0-9]+)*$
# (1-64 chars), description required (1-1024 chars), no model field — unknown
# keys are ignored by Vibe but bigpowers renders clean: name + description only.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/skill-common.sh"
resolve_repo_root
cd "$REPO_ROOT"

source scripts/lib/test-assertions.sh
TA_PASS=0
TA_FAIL=0
TA_TMPDIR="$(mktemp -d)"
trap ta_cleanup EXIT

echo "=== test-vibe-adapter.sh ==="

SKILL="skills/align-grid/SKILL.md"
OUT="$TA_TMPDIR/vibe-skills"

# Single-skill dispatch: srp-engine hands the adapter a JSON record on stdin.
VIBE_SKILLS="$OUT" node scripts/lib/srp-engine.js "$SKILL" --target vibe >/dev/null 2>&1 || true

F="$OUT/align-grid/SKILL.md"
if [[ ! -f "$F" ]]; then
  ta_fail "vibe adapter rendered no SKILL.md for align-grid (render_skill missing?)"
else
  ta_pass "vibe adapter rendered align-grid/SKILL.md"

  # Frontmatter is the block between the first two --- lines.
  FRONTMATTER="$(awk '/^---$/{c++; if (c==2) exit} c==1' "$F")"

  if grep -qE '^name: [a-z0-9]+(-[a-z0-9]+)*$' <<<"$FRONTMATTER"; then
    ta_pass "frontmatter name matches the Vibe regex ^[a-z0-9]+(-[a-z0-9]+)*$"
  else
    ta_fail "frontmatter name missing or not Vibe-regex shaped"
  fi

  if grep -qE '^description: .+' <<<"$FRONTMATTER"; then
    ta_pass "frontmatter carries a description"
  else
    ta_fail "frontmatter description missing"
  fi

  if grep -qE '^model:' <<<"$FRONTMATTER"; then
    ta_fail "frontmatter emits a model key — the Vibe skill schema has none"
  else
    ta_pass "frontmatter emits no model key (Vibe schema has no model field)"
  fi

  if grep -qE '^name: align-grid$' <<<"$FRONTMATTER"; then
    ta_pass "frontmatter name is align-grid"
  else
    ta_fail "frontmatter name is not align-grid"
  fi
fi

echo "$TA_PASS passed, $TA_FAIL failed"
[[ "$TA_FAIL" -eq 0 ]]
