---
bug_id: BUG-2026-12-20-done-stories-missing-verify-evidence
status: fixed
severity: medium
scope: verify-work / evidence
title: "331 done stories have no specs/verifications/<id>-verify.yaml, which verify-work's HARD GATE requires; gate-trace now blocks on them"
files_changed: "scripts/lib/blind-spots.js, scripts/check-blind-spots.sh, scripts/lib/golden-suite-gates.sh, scripts/test-classify-pr-risk.sh, specs/risk-paths.yaml, specs/blind-spots.json, tests/test-blind-spots-status.sh, specs/verifications/verify-gap-baseline.yaml, 55 specs/verifications/<id>-verify.yaml"
approach: "Re-ran the verify commands of the 59 live-capsule stories without evidence (54 plus e94s01-e94s05) and recorded the 55 that proved something; verify-gap-baseline.yaml lists the 277 archived stories and the 4 not verifiable, so only new gaps fire"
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

## Resolution (2026-12-22)

- 55 live-capsule stories have evidence from a real re-run, including e94s01 to e94s05, which are `done` under
  `development_status:` but missing from `stories:`.
- 4 are in the baseline with a reason: e50s01 and e90s01 (no pi install to inspect in the container), e64s02 and
  e69s02 (task t4 greps a host list that e90s05 moved out of `bin/setup.js`, so it exits 1).
- 277 archived stories are in `specs/verifications/verify-gap-baseline.yaml`, by exact id.
