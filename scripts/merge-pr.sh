#!/usr/bin/env bash
# story: e94s02
# merge-pr.sh — the one sanctioned way for an agent to merge a pull request.
#
# Usage: merge-pr.sh <pr-number> [--dry-run] [--delete-branch]
#
# The merge tier (low | medium | high) comes from the files the PR changes, judged by the policy
# on the PR's BASE branch (specs/risk-paths.yaml), so a PR cannot loosen the rule it is judged by.
#   high            not merged: prints why and the command for the human, exits 3.
#   low and medium  merged with --squash, pinned to the head commit it checked, if `gh pr checks`
#                   passes. Anything else (pending, failed, no checks) stops with exit 1.
# --dry-run takes every decision and merges nothing.
#
# Exit: 0 merged (or --dry-run would merge), 1 blocked, 3 needs a human, 64 bad usage.
# Fails closed: if the tier cannot be read, the PR is handed to the human.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/skill-common.sh"
resolve_repo_root

die_usage() { echo "merge-pr: $1" >&2; sed -n '2,15p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2; exit 64; }
blocked() { echo "merge-pr: BLOCKED — $1" >&2; exit 1; }

parse_args() {
  PR=""; DRY_RUN=false; DELETE_BRANCH=false
  local arg
  for arg in "$@"; do
    case "$arg" in
      --dry-run) DRY_RUN=true ;;
      --delete-branch) DELETE_BRANCH=true ;;
      -*) die_usage "unknown option $arg" ;;
      *) [[ "$arg" =~ ^[0-9]+$ ]] || die_usage "not a PR number: $arg"
         [ -z "$PR" ] || die_usage "one PR at a time"
         PR="$arg" ;;
    esac
  done
  [ -n "$PR" ] || die_usage "a PR number is required"
}

read_pr() {
  local view
  view="$(gh pr view "$PR" --json baseRefName,headRefOid,state,isDraft,url 2>&1)" \
    || blocked "cannot read PR #$PR: ${view%%$'\n'*}"
  BASE="$(jq -r '.baseRefName' <<<"$view")"; HEAD_SHA="$(jq -r '.headRefOid' <<<"$view")"
  URL="$(jq -r '.url' <<<"$view")"
  [ "$(jq -r '.state' <<<"$view")" = OPEN ] || blocked "PR #$PR is not open"
  [ "$(jq -r '.isDraft' <<<"$view")" = false ] || blocked "PR #$PR is a draft"
  [[ "$BASE" =~ ^[A-Za-z0-9._/-]+$ && "$BASE" != -* ]] || blocked "odd base branch name"
  [[ "$HEAD_SHA" =~ ^[0-9a-f]{40}$ ]] || blocked "cannot read the PR head commit"
}

# Sets TIER and VERDICT (JSON). Any failure to decide is a high verdict.
classify() {
  local top verdict=""
  top="$(git rev-parse --show-toplevel 2>/dev/null)" || top=""
  if [ -n "$top" ] && git fetch -q origin "+refs/heads/$BASE:refs/remotes/origin/$BASE" 2>/dev/null; then
    verdict="$(bash "$REPO_ROOT/scripts/classify-pr-risk.sh" --pr "$PR" \
      --config "$top/specs/risk-paths.yaml" --policy-ref "origin/$BASE" 2>/dev/null)" || true
  else
    verdict="{\"tier\":\"high\",\"reasons\":[{\"file\":null,\"rule\":\"classify_error\",\"tier\":\"high\",\"detail\":\"cannot read origin/$BASE\"}]}"
  fi
  TIER="$(jq -r '.tier // "high"' <<<"$verdict" 2>/dev/null || true)"
  case "$TIER" in low|medium|high) ;; *) TIER=high ;; esac   # empty, garbage or unknown: high
  VERDICT="$verdict"
}

hand_to_human() {
  echo "merge-pr: PR #$PR needs a human (tier: $TIER)"
  echo "  $URL"
  jq -r '.reasons[]? | select(.tier=="high") | "  - \(.file // "(no file)")  [\(.rule)]\(if .detail then ": " + .detail else "" end)"' \
    <<<"$VERDICT" 2>/dev/null | head -20 || true
  echo "After you have reviewed it, merge it yourself:"
  echo "  gh pr merge $PR --squash --match-head-commit $HEAD_SHA"
  exit 3
}

require_green_checks() {
  local out code=0
  out="$(gh pr checks "$PR" 2>&1)" || code=$?
  case "$code" in
    0) ;;
    8) blocked "checks on PR #$PR have not finished" ;;
    *) blocked "checks on PR #$PR did not pass: ${out%%$'\n'*}" ;;
  esac
}

merge() {
  local args=(pr merge "$PR" --squash --match-head-commit "$HEAD_SHA")
  [ "$DELETE_BRANCH" = true ] && args+=(--delete-branch)
  gh "${args[@]}" || blocked "gh pr merge failed"
  echo "merge-pr: merged PR #$PR (tier: $TIER) at head $HEAD_SHA"
}

main() {
  parse_args "$@"
  command -v jq >/dev/null 2>&1 || blocked "jq is required"
  read_pr
  classify
  [ "$TIER" != high ] || hand_to_human
  require_green_checks
  if [ "$DRY_RUN" = true ]; then
    echo "merge-pr: would merge PR #$PR (tier: $TIER) with --squash --match-head-commit $HEAD_SHA"
    return 0
  fi
  merge
}

main "$@"
