#!/usr/bin/env bash
# Doctrine drift guard — fails CI if any tracked invariants regress.
# Run after sync-skills.sh and before merging any branch.
# Extended by each epic: add new assertions below the relevant section header.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

ERRORS=0

doctrine_fail() {
  echo "FAIL: $*" >&2
  ERRORS=$((ERRORS + 1))
}

doctrine_pass() {
  echo "ok  : $*"
}

# ── Epic 1: Dead skill names in model-profiles.md ─────────────────────────────
# Scope: model-profiles.md is the canonical skill-roster reference.
# Other docs may legitimately reference npm tools or conceptual names.
echo "--- [Epic 1] dead skill names in docs/references/model-profiles.md ---"
DEAD=()
while IFS= read -r name; do
  if [[ ! -d "$name" && ! -d "skills/$name" ]]; then
    DEAD+=("$name")
  fi
done < <(grep -oE '`[a-z][a-z-]+`' docs/references/model-profiles.md \
  | tr -d '`' \
  | grep -E '^[a-z]+-[a-z]+(-[a-z]+)?$' \
  | sort -u)

if [[ ${#DEAD[@]} -eq 0 ]]; then
  doctrine_pass "all skill names in model-profiles.md resolve to real directories"
else
  for name in "${DEAD[@]}"; do
    doctrine_fail "dead skill name in model-profiles.md: '$name' has no matching directory"
  done
fi

# ── Epic 1: Legacy MD artifact names in live docs/ (docs/archive/ exempt) ─────
# docs/archive/ holds historical/exploratory material (Epic 6); legacy names there are expected.
echo "--- [Epic 1] legacy MD artifact names in docs/ ---"
LEGACY_HITS=$(grep -rE "PLAN\.md|STATE\.md|PROJECT\.md|CONTEXT\.md|SUMMARY\.md|VERIFICATION\.md|RESEARCH\.md|RELEASE-PLAN\.md" \
  docs/ 2>/dev/null \
  | grep -v "docs/archive/" \
  | grep -v "specs/archive" \
  | wc -l | tr -d ' ') || true
if [[ "$LEGACY_HITS" -eq 0 ]]; then
  doctrine_pass "no legacy MD artifact names in live docs/ (docs/archive/ exempt)"
else
  doctrine_fail "legacy MD artifact names found in docs/ ($LEGACY_HITS occurrences)"
  grep -rE "PLAN\.md|STATE\.md|PROJECT\.md|CONTEXT\.md|SUMMARY\.md|VERIFICATION\.md|RESEARCH\.md|RELEASE-PLAN\.md" \
    docs/ 2>/dev/null \
    | grep -v "docs/archive/" \
    | grep -v "specs/archive" | sed -n '1,20p' >&2  # sed reads to the end; `head` races pipefail (BUG-2026-11-02-pipefail-pipe-race)
fi

# ── Epic 1: Skill count consistency ───────────────────────────────────────────
echo "--- [Epic 1] skill count consistency ---"
LIVE_COUNT=$(grep -L '^description: "TOMBSTONE' skills/*/SKILL.md 2>/dev/null | wc -l | tr -d ' ')
# Fallback: count root-level skill dirs if skills/ doesn't exist (pre-e29 layout)
if [[ "$LIVE_COUNT" -eq 0 ]]; then
  LIVE_COUNT=$(ls -d */SKILL.md 2>/dev/null | wc -l | tr -d ' ')
fi
STALE_COUNT_HITS=$(grep -rE "expect [0-9]+" docs/ 2>/dev/null \
  | grep -v "expect $LIVE_COUNT" | wc -l | tr -d ' ') || true
if [[ "$STALE_COUNT_HITS" -eq 0 ]]; then
  doctrine_pass "skill count annotations match live count ($LIVE_COUNT)"
else
  doctrine_fail "stale skill count annotation in docs/ (live=$LIVE_COUNT, $STALE_COUNT_HITS mismatches)"
  grep -rE "expect [0-9]+" docs/ 2>/dev/null | grep -v "expect $LIVE_COUNT" >&2
fi

# ── Epic 2: Non-canonical specs/ subpaths ─────────────────────────────────────
# Exclusions: specs/archive, specs/epics/archive, CHANGELOG.md (auto-gen),
#   specs/verifications/reports/ (generated reports), PLAN-evolve-structure.md
#   (migration plan that documents the before→after paths as historical record).
echo "--- [Epic 2] canonical specs/ subpaths ---"
LEGACY_SPECS=$(grep -rE --exclude-dir=.claude --exclude-dir=.venv "specs/(requirements|plans|audit)\b" \
  --include="*.md" --include="*.sh" --include="*.yaml" --include="*.yml" --include="*.json" . \
  2>/dev/null \
  | grep -v "specs/archive\|specs/epics/archive\|docs/archive/\|\.git\|node_modules\|\.gemini\|\.cursor" \
  | grep -v "CHANGELOG\.md\|specs/verifications/reports/\|PLAN-evolve-structure\.md" \
  | wc -l | tr -d ' ') || true
if [[ "$LEGACY_SPECS" -eq 0 ]]; then
  doctrine_pass "no legacy specs/ subpaths (requirements/, plans/, audit/)"
else
  doctrine_fail "legacy specs/ subpaths found ($LEGACY_SPECS occurrences)"
  grep -rE --exclude-dir=.claude --exclude-dir=.venv "specs/(requirements|plans|audit)\b" \
    --include="*.md" --include="*.sh" --include="*.yaml" --include="*.yml" --include="*.json" . \
    2>/dev/null \
    | grep -v "specs/archive\|specs/epics/archive\|docs/archive/\|\.git\|node_modules\|\.gemini\|\.cursor" \
    | grep -v "CHANGELOG\.md\|specs/verifications/reports/\|PLAN-evolve-structure\.md" \
    | sed -n '1,10p' >&2
fi

# ── Epic 3: BCP slop guard ────────────────────────────────────────────────────
echo "--- [Epic 3] BCP terminology ---"
BCP_SLOP=$(grep -ri --exclude-dir=.claude --exclude-dir=.venv --exclude-dir=.git --exclude-dir=node_modules "build commit point" . 2>/dev/null \
  | grep -v "specs/archive\|\.git\|node_modules\|\.gemini\|\.cursor\|validate-doctrine\.sh" \
  | wc -l | tr -d ' ') || true
if [[ "$BCP_SLOP" -eq 0 ]]; then
  doctrine_pass "no 'Build Commit Point' slop — BCP = Business Complexity Points"
else
  doctrine_fail "'Build Commit Point' found ($BCP_SLOP hits) — canonical term is 'Business Complexity Points'; see docs/references/bcp.md"
  grep -ri --exclude-dir=.claude --exclude-dir=.venv --exclude-dir=.git --exclude-dir=node_modules "build commit point" . 2>/dev/null \
    | grep -v "specs/archive\|\.git\|node_modules\|\.gemini\|\.cursor\|validate-doctrine\.sh" | sed -n '1,5p' >&2
fi

# ── Epic 4: SKILL.md size cap ─────────────────────────────────────────────────
echo "--- [Epic 4] SKILL.md size cap ---"
if bash "$REPO_ROOT/scripts/check-skill-size.sh" >/dev/null 2>&1; then
  doctrine_pass "all SKILL.md files within tiered size cap (150 critical-path / 120 utility)"
else
  doctrine_fail "a SKILL.md exceeds its size cap — run: bash scripts/check-skill-size.sh"
  bash "$REPO_ROOT/scripts/check-skill-size.sh" 2>&1 | grep "^FAIL:" >&2 || true
fi

# ── Epic 5: Critical-path skills document a handoff target ─────────────────────
echo "--- [Epic 5] critical-path handoff targets ---"
CRITICAL_HANDOFF=(survey-context plan-work develop-tdd verify-work audit-code release-branch kickoff-branch commit-message)
MISSING_HANDOFF=()
for s in "${CRITICAL_HANDOFF[@]}"; do
  if [[ ! -f "$s/SKILL.md" && ! -f "skills/$s/SKILL.md" ]]; then continue; fi
  if grep -q '^description: "TOMBSTONE' "skills/${s}/SKILL.md" 2>/dev/null; then continue; fi
  if ! grep -qiE "handoff|next_skill|next:" "${s}/SKILL.md" "skills/${s}/SKILL.md" 2>/dev/null; then
    MISSING_HANDOFF+=("$s")
  fi
done
if [[ ${#MISSING_HANDOFF[@]} -eq 0 ]]; then
  doctrine_pass "all critical-path skills document a handoff target"
else
  for s in "${MISSING_HANDOFF[@]}"; do
    doctrine_fail "critical-path skill '$s' has no documented handoff/next_skill"
  done
fi

# ── CI: orphan gitlinks break actions/checkout submodule cleanup ───────────────
echo "--- [CI] orphan gitlinks ---"
# shellcheck source=lib/check-orphan-gitlinks.sh
source "$REPO_ROOT/scripts/lib/check-orphan-gitlinks.sh"
if check_orphan_gitlinks "$REPO_ROOT" >/dev/null; then
  doctrine_pass "no orphan gitlinks"
else
  doctrine_fail "git index contains gitlink(s) without .gitmodules URL — breaks actions/checkout"
  check_orphan_gitlinks "$REPO_ROOT" >&2 || true
fi

# ── CI: trace-stories wrapper smoke (REPO_ROOT must be set under set -u) ───────
echo "--- [CI] trace-stories wrapper smoke ---"
if bash "$REPO_ROOT/scripts/trace-stories.sh" --help >/dev/null 2>&1; then
  doctrine_pass "trace-stories.sh --help exits 0 (REPO_ROOT initialized)"
else
  doctrine_fail "trace-stories.sh --help failed — REPO_ROOT likely unset; run: bash scripts/trace-stories.sh --help"
fi

# ── Summary ────────────────────────────────────────────────────────────────────
echo "---"
if [[ "$ERRORS" -eq 0 ]]; then
  echo "validate-doctrine: ALL checks passed"
  exit 0
else
  echo "validate-doctrine: $ERRORS check(s) FAILED" >&2
  exit 1
fi
