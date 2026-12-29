#!/usr/bin/env bash
# story: e94s02 e94s03 e95s03
# merge-pr.sh — the one sanctioned way for an agent to merge a pull request.
#
# Usage: merge-pr.sh <pr-number> [--dry-run] [--delete-branch] [--timeout SECONDS] [--interval SECONDS]
#
# The merge tier (low | medium | high) comes from the files the PR changes, judged by the policy
# on the PR's BASE branch (specs/risk-paths.yaml), so a PR cannot loosen the rule it is judged by.
#   high            not merged: prints why and the command for the human, exits 3.
#   low and medium  merged with --squash, pinned to the head commit whose checks it saw, once every
#                   check has finished and at least one passed. It waits for pending checks.
# --dry-run takes every decision and merges nothing; it does not wait.
#
# Exit: 0 merged (or --dry-run would merge or wait), 1 blocked (failed check, closed or draft PR, merge
#       refused), 2 checks still pending at the timeout, 3 needs a human, 4 no checks, or nothing
#       passed, 5 head moved after the checks, 64 bad usage.
# Fails closed: if the tier cannot be read, the PR is handed to the human.
# Defaults: --timeout 1500, --interval 30. With no checks at all it waits at most 60 s for CI to start.
# Every GitHub call is REST (`gh api`), never GraphQL: a Claude Code cloud session refuses GraphQL (403),
# and `gh pr view|checks|merge` all use it (BUG-2026-12-28-merge-pr-needs-graphql). An answer that cannot
# be read blocks the merge.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/skill-common.sh"
source "$(dirname "${BASH_SOURCE[0]}")/lib/land-risk-engine.sh"
resolve_repo_root

die_usage() { echo "merge-pr: $1" >&2; sed -n '2,17p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2; exit 64; }
fail_code() { echo "merge-pr: BLOCKED — $2" >&2; exit "$1"; }
blocked() { fail_code 1 "$1"; }
need_int() { [[ "${2:-}" =~ ^[0-9]+$ ]] && [ "$2" -ge "$3" ] || die_usage "$1 needs a whole number of at least $3"; }

parse_args() {
  PR=""; DRY_RUN=false; DELETE_BRANCH=false; TIMEOUT=1500; INTERVAL=30
  while [ $# -gt 0 ]; do
    case "$1" in
      --dry-run) DRY_RUN=true ;;
      --delete-branch) DELETE_BRANCH=true ;;
      --timeout) need_int --timeout "${2:-}" 0; TIMEOUT="$2"; shift ;;
      --interval) need_int --interval "${2:-}" 1; INTERVAL="$2"; shift ;;
      -*) die_usage "unknown option $1" ;;
      *) [[ "$1" =~ ^[0-9]+$ ]] || die_usage "not a PR number: $1"
         [ -z "$PR" ] || die_usage "one PR at a time"
         PR="$1" ;;
    esac
    shift
  done
  [ -n "$PR" ] || die_usage "a PR number is required"
}

read_pr() {
  local view
  # stdout only. gh >= 2.105 prints a multi-line "gh event listen" hint on stderr when it detects an
  # agent caller, and jq cannot read text in front of the JSON: folded in with 2>&1, every run died
  # with a parse error (exit 5) before any verdict. gh's own error text is still written to stderr,
  # right above the BLOCKED line.
  view="$(gh api "repos/{owner}/{repo}/pulls/$PR")" \
    || blocked "cannot read PR #$PR"
  jq -e 'type == "object"' <<<"$view" >/dev/null 2>&1 || blocked "cannot read PR #$PR"
  BASE="$(jq -r '.base.ref // empty' <<<"$view")"; HEAD_SHA="$(jq -r '.head.sha // empty' <<<"$view")"
  HEAD_REF="$(jq -r '.head.ref // empty' <<<"$view")"
  # A branch is deleted after the merge only when it lives in the base repository, never a fork's.
  SAME_REPO=false
  [ "$(jq -r '.head.repo.full_name // "a"' <<<"$view")" = "$(jq -r '.base.repo.full_name // "b"' <<<"$view")" ] && SAME_REPO=true
  URL="$(jq -r '.html_url // empty' <<<"$view")"
  [ "$(jq -r '.state // empty' <<<"$view")" = open ] || blocked "PR #$PR is not open"
  # `.draft // empty` would turn a real false into "missing"; tostring keeps false and shows a missing value as null.
  [ "$(jq -r '.draft | tostring' <<<"$view")" = false ] || blocked "PR #$PR is a draft or its state is unreadable"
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
    if risk_engine_differs "$REPO_ROOT" "$top" "origin/$BASE"; then
      verdict="{\"tier\":\"high\",\"reasons\":[{\"file\":null,\"rule\":\"engine_differs\",\"tier\":\"high\",\"detail\":\"the merge scripts here differ from origin/$BASE; run them from $BASE\"}]}"
    fi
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

# $1 = JSON array of {name, bucket}. Returns 0 when green and 1 while a check is pending; stops the
# script for anything else. An unknown bucket is a failure.
judge_checks() {
  local bad pending passed
  bad="$(jq -r '[.[] | select(.bucket as $b | ["pass","skipping","pending"] | index($b) | not) | .name] | join(", ")' <<<"$1" 2>/dev/null | tr -d '[:cntrl:]')" || bad="checks that could not be read"
  [ -z "$bad" ] || blocked "checks on PR #$PR did not pass: $bad"
  pending="$(jq '[.[] | select(.bucket == "pending")] | length' <<<"$1" 2>/dev/null)" || pending=1   # unreadable: not green
  [ "$pending" -eq 0 ] || return 1
  passed="$(jq '[.[] | select(.bucket == "pass")] | length' <<<"$1" 2>/dev/null)" || passed=0
  [ "$passed" -gt 0 ] || fail_code 4 "no check passed on PR #$PR (only skipped ones)"
}

# read_checks: the checks of HEAD_SHA as a JSON array of {name, bucket}, the shape judge_checks reads.
# Check runs and commit statuses both count, as they do in `gh pr checks`. A check run that is not
# completed, or a status that is pending, is "pending"; only success is "pass", skipped and neutral are
# "skipping", everything else, including a value this script does not know, is "fail". A list shorter than
# its total_count is cut off by paging, so it is unreadable: nothing is returned and the caller blocks.
read_checks() {
  local runs statuses
  runs="$(gh api "repos/{owner}/{repo}/commits/$HEAD_SHA/check-runs?per_page=100" 2>/dev/null)" || return 1
  statuses="$(gh api "repos/{owner}/{repo}/commits/$HEAD_SHA/status?per_page=100" 2>/dev/null)" || return 1
  jq -cn --argjson r "$runs" --argjson s "$statuses" '
    def rb: if .status != "completed" then "pending" elif .conclusion == "success" then "pass"
            elif (.conclusion == "skipped" or .conclusion == "neutral") then "skipping" else "fail" end;
    def sb: if .state == "success" then "pass" elif .state == "pending" then "pending" else "fail" end;
    if ($r.total_count | type) != "number" or ($r.check_runs | length) < $r.total_count
       or (($s.total_count // 0) > ($s.statuses | length)) then error("incomplete")
    else [$r.check_runs[] | {name, bucket: rb}] + [$s.statuses[] | {name: .context, bucket: sb}] end' 2>/dev/null
}

wait_for_checks() {
  local deadline=$((SECONDS + TIMEOUT)) json grace_end
  grace_end=$((SECONDS + (TIMEOUT < 60 ? TIMEOUT : 60)))
  while :; do
    json="$(read_checks || true)"
    # Test for an empty reply in the shell: jq -e on empty input exits 4 in some versions and 0 in others.
    if [ -n "$json" ] && jq -e 'type == "array" and length > 0' <<<"$json" >/dev/null 2>&1; then
      if judge_checks "$json"; then return 0; fi
      [ "$DRY_RUN" = false ] || { echo "merge-pr: checks on PR #$PR are pending; a real run would wait up to ${TIMEOUT}s (would wait)"; exit 0; }
    elif [ "$SECONDS" -ge "$grace_end" ] || [ "$DRY_RUN" = true ]; then
      fail_code 4 "no checks reported on PR #$PR"
    fi
    [ "$SECONDS" -lt "$deadline" ] || fail_code 2 "checks on PR #$PR still pending after ${TIMEOUT}s"
    sleep "$INTERVAL"
  done
}

head_now() { gh api "repos/{owner}/{repo}/pulls/$PR" 2>/dev/null | jq -r '.head.sha // empty' 2>/dev/null || true; }

require_same_head() {
  local now; now="$(head_now)"
  [ "$now" = "$HEAD_SHA" ] || fail_code 5 "the head of PR #$PR moved after the checks (was ${HEAD_SHA:0:8}, now ${now:0:8}); run merge-pr again"
}

merge() {
  local out
  # sha pins the merge to the head whose checks were judged: GitHub answers 409 if the head moved.
  if ! out="$(gh api -X PUT "repos/{owner}/{repo}/pulls/$PR/merge" -f merge_method=squash -f sha="$HEAD_SHA" 2>&1)"; then
    [ "$(head_now)" = "$HEAD_SHA" ] || fail_code 5 "the head of PR #$PR moved; the merge was not retried"
    printf '%s\n' "$out" | tr -d '[:cntrl:]' | cut -c1-300 >&2
    blocked "the merge of PR #$PR was refused"
  fi
  jq -e '.merged == true' <<<"$out" >/dev/null 2>&1 || blocked "GitHub did not confirm the merge of PR #$PR"
  echo "merge-pr: merged PR #$PR (tier: $TIER) at head $HEAD_SHA"
  if [ "$DELETE_BRANCH" = true ]; then
    if [ "$SAME_REPO" = true ] && [[ "$HEAD_REF" =~ ^[A-Za-z0-9._/-]+$ ]] \
       && gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/$HEAD_REF" >/dev/null 2>&1; then
      echo "merge-pr: deleted branch $HEAD_REF"
    else
      echo "merge-pr: the branch was not deleted (a fork's branch, or GitHub refused); delete it yourself if you want" >&2
    fi
  fi
}

main() {
  parse_args "$@"
  command -v jq >/dev/null 2>&1 || blocked "jq is required"
  read_pr
  classify
  [ "$TIER" != high ] || hand_to_human
  wait_for_checks
  if [ "$DRY_RUN" = true ]; then
    echo "merge-pr: would merge PR #$PR (tier: $TIER) with --squash --match-head-commit $HEAD_SHA"
    return 0
  fi
  require_same_head
  merge
}

main "$@"
