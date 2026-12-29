---
bug_id: BUG-2026-12-28-new-blind-spot-passes-ci
status: fixed
severity: medium
scope: verification gates
title: "A new traceability blind spot does not fail CI"
risk_level: low
---

# BUG-2026-12-28-new-blind-spot-passes-ci

## Problem

PR 280 recorded it: CI runs `tests/test-blind-spots-status.sh`, which tests the scanner, and never runs `scripts/check-blind-spots.sh` against the repository. A done story with no verify evidence and no baseline entry passes CI.

## Fix

Story e95s02. The golden suite now has a `blind-spots-scan` gate that runs `scripts/check-blind-spots.sh` on the
repository, and CI runs the golden suite (`run-verification-gates.sh`), so a HIGH finding that is not in
`specs/verifications/verify-gap-baseline.yaml` fails CI. `tests/test-blind-spots-gate.sh` (gate `blind-spots-gate`)
checks the wiring, runs the real scan on a fresh clone (it must pass), then marks a new story done with no
evidence in that clone (it must fail and name the story).

The scan gives the same result on a fresh clone as on the maintainer machine: 1236 findings, exit 0, the same
list. It reads repository files only, so no check needed carving out as machine-dependent.

The baseline of 281 stories is not shrunk, and MEDIUM and LOW findings still do not fail.

## Verify

- `bash tests/test-blind-spots-gate.sh`
- `grep -q check-blind-spots scripts/lib/golden-suite-gates.sh && bash scripts/check-blind-spots.sh`
