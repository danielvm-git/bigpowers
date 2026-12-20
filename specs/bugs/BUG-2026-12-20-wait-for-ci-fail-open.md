---
bug_id: BUG-2026-12-20-wait-for-ci-fail-open
status: open
severity: high
scope: release gate
title: wait-for-ci.sh reports success when every run was cancelled or timed out
---

# BUG-2026-12-20-wait-for-ci-fail-open

## Problem

**Actual:** `scripts/wait-for-ci.sh` exits 0 and prints "All 0 workflow(s) passed" when every run on the
commit finished as `cancelled`, `timed_out`, `startup_failure` or `action_required`.
**Expected:** only a run that succeeded counts; anything else that finished is a failure, and a commit with
no successful run is not green.
**Reproduce:** put a `gh` on PATH whose `gh run list` returns two completed runs with conclusions
`cancelled` and `timed_out`; run `wait-for-ci.sh --commit <sha> --branch x`. It exits 0.

**History:** novel; same family as BUG-2026-11-07-assert-epic-gate-fail-open (a gate that cannot fail).
**Security impact:** NONE directly. It weakens the release gate that `release-branch` step 7b relies on, so a
cancelled pipeline can be reported as verified. No security exploit path identified.

## Root Cause Analysis

The script counts `failure` as the only bad conclusion and treats "nothing pending and no failure" as
success, even when the number of successes is zero. Risk level: Low (one function).

## TDD Fix Plan

1. **RED**: with a `gh` shim, runs that are all cancelled, all timed out, or mixed success and cancelled, exit non-zero
   **GREEN**: count `success`, `skipped` and `neutral` as passing; any other completed conclusion is a failure;
   require at least one `success`
   **verify**: `bash scripts/test-wait-for-ci.sh`

Fixed in story e94s03, which already depends on this script.

## Acceptance Criteria

- [ ] A cancelled or timed-out run is reported as a failure
- [ ] Zero successful runs is never green
- [ ] Existing release-branch behaviour for green and failed runs is unchanged

## Resolution

<!-- filled in by validate-fix -->
