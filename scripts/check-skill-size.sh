#!/usr/bin/env bash
# Skill size guard — enforces tiered line caps on every */SKILL.md file.
# Run after any SKILL.md edits to validate size compliance.
# Critical-path skills: 150 lines max. All others: 120 lines max.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"
# SKILLS_ROOT: use skills/ when it exists, fall back to repo root
SKILLS_ROOT="$REPO_ROOT"
[[ -d "$REPO_ROOT/skills" ]] && SKILLS_ROOT="$REPO_ROOT/skills"

ERRORS=0

report_oversize() {
  echo "FAIL: $*" >&2
  ERRORS=$((ERRORS + 1))
}

# Critical-path skills with the 150-line cap come from the one name table (e56s03).
# story: e56s03
CRITICAL_PATH=()
while IFS= read -r name; do CRITICAL_PATH+=("$name"); done \
  < <(jq -r 'to_entries[] | select(.value.size_cap == 150) | .key' "$(dirname "$0")/lib/skill-table.json")
[[ ${#CRITICAL_PATH[@]} -gt 0 ]] || { echo "FAIL: skill-table.json lists no 150-line skill" >&2; exit 1; }

# Check all */SKILL.md files
for skill_file in "$SKILLS_ROOT"/*/SKILL.md; do
  skill_name="$(basename "$(dirname "$skill_file")")"
  line_count=$(wc -l < "$skill_file")

  # Determine cap based on critical-path membership
  is_critical=0
  for critical in "${CRITICAL_PATH[@]}"; do
    if [[ "$skill_name" == "$critical" ]]; then
      is_critical=1
      break
    fi
  done

  if [[ $is_critical -eq 1 ]]; then
    CAP=150
  else
    CAP=120
  fi

  if [[ $line_count -gt $CAP ]]; then
    report_oversize "$skill_name/SKILL.md is $line_count lines (cap $CAP)"
  fi
done

# Summary
echo "---"
if [[ "$ERRORS" -eq 0 ]]; then
  echo "check-skill-size: ALL within cap"
  exit 0
else
  echo "check-skill-size: $ERRORS file(s) over cap" >&2
  exit 1
fi
