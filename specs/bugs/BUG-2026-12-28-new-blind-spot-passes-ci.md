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

Story e95s02.

## Verify

- `grep -rq 'check-blind-spots.sh' .github/workflows scripts/lib/golden-suite-gates.sh`
