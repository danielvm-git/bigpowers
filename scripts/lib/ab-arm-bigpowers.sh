#!/usr/bin/env bash
# story: e58s01 e58s04
# ab-arm-bigpowers.sh — provision an A/B eval workdir the way a bigpowers user has it.
# Runs inside the workdir. $AB_BP_ROOT is the bigpowers checkout.
# Copies (never symlinks): the agent must not be able to walk back into the repo,
# where the hidden tests live.
#
#   AB_BP_SKILLS  all (default) | none | comma list of skill names
# scripts/ is copied only when at least one skill is.
set -euo pipefail
: "${AB_BP_ROOT:?AB_BP_ROOT must point at the bigpowers checkout}"
SKILLS="${AB_BP_SKILLS-all}"

skill_dirs() {
  case "$SKILLS" in
    all) for d in "$AB_BP_ROOT"/skills/*/; do echo "${d%/}"; done ;;
    none) ;;
    "") echo "AB_BP_SKILLS is empty: name the skills, or use all | none" >&2; exit 2 ;;
    *) for name in ${SKILLS//,/ }; do
         [[ -d "$AB_BP_ROOT/skills/$name" ]] || { echo "unknown skill: $name" >&2; exit 2; }
         echo "$AB_BP_ROOT/skills/$name"
       done ;;
  esac
}

# The scripts/ a user project gets (.npmignore): no tests, no gates and no trace of this eval.
# The Node scripts need js-yaml, which an installed package resolves from its own node_modules.
copy_scripts() {
  [[ -d "$AB_BP_ROOT/node_modules/js-yaml" ]] || { echo "run npm ci in $AB_BP_ROOT first" >&2; exit 2; }
  COPYFILE_DISABLE=1 tar -C "$AB_BP_ROOT" --exclude='scripts/test-*' --exclude='scripts/golden-*' \
    --exclude='scripts/*ab-eval.sh' --exclude='scripts/ab-sandbox.sh' --exclude='scripts/lib/ab[-_]*' \
    --exclude='__pycache__' -cf - scripts | tar -xf -
  mkdir -p scripts/node_modules
  cp -R "$AB_BP_ROOT/node_modules/js-yaml" scripts/node_modules/js-yaml
}

mkdir -p specs/bugs specs/verifications
dirs="$(skill_dirs)"
if [[ -n "$dirs" ]]; then
  mkdir -p .claude/skills .agents/skills
  while IFS= read -r skill_dir; do
    name="$(basename "$skill_dir")"
    cp -R "$skill_dir" ".claude/skills/$name"
    cp -R "$skill_dir" ".agents/skills/$name"
  done <<< "$dirs"
  copy_scripts
fi
cp "$AB_BP_ROOT/specs/benchmarks/ab/arms/bigpowers/CLAUDE.md" CLAUDE.md
cp CLAUDE.md AGENTS.md
