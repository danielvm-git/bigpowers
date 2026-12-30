---
bug_id: BUG-2026-12-29-record-merge-blocked-trigger
status: fixed
severity: medium
scope: delivery metrics
title: "The record-merge workflow fails at startup"
risk_level: high
---

# BUG-2026-12-29-record-merge-blocked-trigger

## Problem

The first run of `record-merge.yml`, on the merge of PR 297, ended in `startup_failure` with no
job. GitHub blocks `pull_request_target` by default in public repositories since 2026-12-02
(<https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2/>).
No `metrics` branch was created.

## Fix

Trigger on `push` to main. `--recent 20` fills in the merges that have no row, PR 297 included.

## Verify

- `bash scripts/test-record-at-merge.sh`
