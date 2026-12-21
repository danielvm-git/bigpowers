#!/usr/bin/env bash
# story: e94s02
# land-risk-engine.sh — is the merge-tier engine that is running now the base branch's engine?
#
# merge-pr.sh and land-branch.sh read the policy from the base branch, but they run from the working
# tree, which in the normal flow is the PR branch. A PR that changes the classifier (even with an honest
# bug that makes it answer low) would judge itself. When the scripts run from the repository being
# merged and differ from the base, the caller treats the tier as high (review round 2, PR 275).
# Sourced; defines risk_engine_differs.

RISK_ENGINE_FILES=(
  scripts/merge-pr.sh
  scripts/land-branch.sh
  scripts/lib/land-branch-push.sh
  scripts/classify-pr-risk.sh
  scripts/lib/classify-pr-risk.js
  scripts/lib/skill-common.sh
  scripts/lib/land-risk-engine.sh
)

# risk_engine_differs <engine-root> <repo-top> <base-ref>: exit 0 when the engine under <engine-root>
# is part of <repo-top> and any of its files there differs from <base-ref> (or is missing there).
# An engine installed outside the repository (another project) is not the PR's to change: exit 1.
risk_engine_differs() {
  local engine_root top
  engine_root="$(cd "$1" 2>/dev/null && pwd -P)" || return 0
  top="$(cd "$2" 2>/dev/null && pwd -P)" || return 0
  [ "$engine_root" = "$top" ] || return 1
  ! git -C "$top" diff --quiet "$3" -- "${RISK_ENGINE_FILES[@]}" 2>/dev/null
}
