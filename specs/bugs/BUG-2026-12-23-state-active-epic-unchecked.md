---
bug_id: BUG-2026-12-23-state-active-epic-unchecked
status: fixed
severity: low
scope: verification gates
title: "state.yaml can name a finished epic as active and no gate notices"
files_changed: "scripts/lib/g12_status_check.py, scripts/golden-g12-status-consistency.sh, specs/state.yaml"
approach: "G-12 check 6 fails when active_epic is done, with a self-test case; state.yaml corrected."
risk_level: low
commit_message: "fix(gates): fail when state.yaml names a done epic as active"
---

# BUG-2026-12-23-state-active-epic-unchecked

GitHub issue #185.

## Problem

G-12 compares execution-status.yaml, release-plan.yaml and each epic.yaml, but never reads state.yaml. It named e86 as active after e86 was done.

## Fix

G-12 check 6 fails when active_epic is done, with a self-test case; state.yaml corrected.

## Verify

- `bash scripts/golden-g12-status-consistency.sh --self-test && bash scripts/golden-g12-status-consistency.sh`
