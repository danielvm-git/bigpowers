---
bug_id: BUG-2026-12-22-guard-normalize-probe-serial
status: fixed
severity: medium
scope: verification gates
title: "story-verify fails on macOS because the git guard fixture test runs past the 120 s limit"
files_changed: "scripts/test-guard-git-normalize.js, scripts/run-story-verify.sh"
approach: "Deal the TS probe's rows out to one probe per CPU, raise the verify limit to 300 s, and report a timeout as a timeout"
risk_level: low
commit_message: "fix(gates): run the guard fixture probe in parallel and name verify timeouts"
---

# BUG-2026-12-22-guard-normalize-probe-serial

## Problem

**Actual:** `bash scripts/run-story-verify.sh` fails e94s04 on macOS. The only output is the test's title line, so the cause is not visible. The test passes when run on its own.

**Expected:** The test finishes inside the limit, and a verify that does not is reported as timed out.

**Source:** Preflight on macOS (8 CPUs) on 2026-12-22, on commit eb0a9171. CI on Linux was green on the same commit.

## Root cause

`scripts/test-guard-git-normalize.js` checks 621 fixture rows three ways. The two shell hooks run one row per CPU, but `scripts/omp-guard-probe.ts` judged all rows in one process, and each row starts git synchronously. That step took 102 s of a 184 s run; the limit was 120 s. Starting a process is slower on macOS, so Linux stayed under the limit.

The runner gave no hint because a killed command prints nothing, and the exit code (124, or 142 from the perl fallback) was not read.

## Fix

- The rows are dealt out to one probe per CPU. Every row is still judged by the shell hook, the pi fallback and the TS guard. A probe that fails or skips a row fails the test.
- The limit is 300 s. The parallel test took 119 s with other work running on the Mac, which leaves no margin under 120 s.
- A verify that runs past the limit prints `timed out after N s`.

## Acceptance Criteria

- [x] `node scripts/test-guard-git-normalize.js` passes with all 621 rows
- [x] `bash scripts/run-story-verify.sh e94s04` passes on macOS
- [x] `bash scripts/run-story-verify.sh --self-test` fails when a timeout is not named
