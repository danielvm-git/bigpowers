---
bug_id: BUG-2026-12-20-wait-for-ci-fail-open
status: resolved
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

- [x] A cancelled or timed-out run is reported as a failure
- [x] Zero successful runs is never green
- [x] Existing release-branch behaviour for green and failed runs is unchanged

## Resolution

**Fixed:** 2026-12-20
**Root cause confirmed:** the script named `failure` as the only bad conclusion and treated "nothing pending, no failure" as success, even with zero successful runs.
**Fix applied:** only `success`, `skipped` and `neutral` are acceptable; every other completed conclusion is a failure (and is printed with its conclusion), and a commit with no successful run exits 1.
**Hardening added:** `scripts/test-wait-for-ci.sh`, 14 cases with a fake `gh`: all cancelled, all timed out, success plus cancelled, startup failure, action required, only skipped, a run of another commit, pending and no-run timeouts. Seven of them failed before the fix.
**Generalize sweep:** no other script, hook or skill names only `failure` as a bad conclusion (`specs/verifications/generalize-sweep-BUG-2026-12-20-wait-for-ci-fail-open.json`). `merge-pr.sh` reads `gh pr checks` buckets and treats an unknown bucket as a failure.
**Evidence:** `bash scripts/test-wait-for-ci.sh` (14 passed); full gates 77 of 77.
**Commit:** `fix(scripts): wait-for-ci reports success only for a run that succeeded`
