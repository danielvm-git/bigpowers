---
bug_id: BUG-2026-12-28-merge-pr-needs-graphql
status: fixed
severity: low
scope: merge by risk
title: "merge-pr.sh cannot run where GitHub GraphQL is refused"
risk_level: high
---

# BUG-2026-12-28-merge-pr-needs-graphql

## Problem

`scripts/merge-pr.sh` reads the PR with `gh pr view` and `gh pr checks`, which use GraphQL. In a Claude Code cloud session GraphQL answers 403, so the only sanctioned merge path does not work there, even for a low-tier PR.

## Fix

Story e95s03. `merge-pr.sh` makes only REST calls (`gh api`): the PR over `pulls/N`, its checks from the check
runs and commit statuses of the head commit, the head again before the merge, and the merge as
`PUT pulls/N/merge` with `merge_method=squash` and `sha=<verified head>` (GitHub answers 409 if the head moved).
`--delete-branch` deletes the branch over REST, and only when it lives in the base repository.
The tiers, the wait for every check, the refusal of a PR with no checks and the human handoff are unchanged.
An answer the script cannot read blocks the merge: a check list shorter than its `total_count` is unreadable.

`scripts/test-merge-pr.sh` now runs against a fake `gh` that refuses every `gh pr` call like a cloud session
does and serves only REST, so every existing case is the cloud case. It also asserts no `gh pr` call is made.

## Verify

- `bash scripts/test-merge-pr.sh`
- `bash scripts/test-merge-pr.sh --ci-lock`
- `bash scripts/test-merge-guard-hook.sh`
