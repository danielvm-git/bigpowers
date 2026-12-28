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

Story e95s03.

## Verify

- `bash scripts/test-merge-pr.sh`
