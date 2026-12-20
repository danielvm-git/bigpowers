---
bug_id: BUG-2026-12-20-done-stories-missing-verify-evidence
status: open
severity: medium
scope: verify-work / evidence
title: "331 done stories have no specs/verifications/<id>-verify.yaml, which verify-work's HARD GATE requires; gate-trace now blocks on them"
files_changed: "(none yet)"
approach: "Backfill evidence for the 54 live-capsule stories by re-running their verify commands; baseline the 277 archived stories in one dated file that blind-spots reads, so only new gaps fire"
risk_level: low
commit_message: "fix(verify): backfill or baseline verify evidence for done stories"
---

# BUG-2026-12-20: done stories without verify evidence

Found by fixing BUG-2026-12-08-blind-spots-status-parser-vacuous: once blind-spots read real story
status, its verify-gap check fired for the first time.

## Problem

- **Actual:** 331 stories are `done` in `specs/execution-status.yaml` with no
  `specs/verifications/<id>-verify.yaml`. 277 belong to archived epics, 54 to live capsules
  (e60 to e91, including e84s01, e86s01, e86s02, e89s01–s07, e90s01–s02, e91s01, e50s01–s02, e52s01).
  Only 31 per-story evidence files exist.
- **Expected:** `skills/verify-work/SKILL.md` (HARD GATE, e45s13) writes one evidence file per story
  before it is marked done.
- **Effect:** `scripts/lib/completeness-critic.sh` (behind `gate-trace`) counts each HIGH blind-spot
  finding as a BLOCKER, so `bash scripts/run-gate-trace-verify.sh` exits 1. CI only runs its
  `--self-test`, so CI stays green.

## Fix options

1. Backfill the 54 live-capsule stories by re-running each story's `verify:` command through
   verify-work and recording the result.
2. Baseline the 277 archived stories in one dated list that blind-spots skips, so only stories
   finished from now on can raise verify-gap.

## Verify

- `bash scripts/check-blind-spots.sh` reports 0 HIGH.
- `bash tests/test-blind-spots-status.sh` still passes.
