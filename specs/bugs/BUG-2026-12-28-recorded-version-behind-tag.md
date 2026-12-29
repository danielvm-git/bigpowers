---
bug_id: BUG-2026-12-28-recorded-version-behind-tag
status: fixed
severity: low
scope: release
title: "The version recorded on main is behind the last tag"
risk_level: low
---

# BUG-2026-12-28-recorded-version-behind-tag

## Problem

`package.json` and `specs/state.yaml` say 2.99.3 while the last tag is v2.103.3. This follows from the fix of BUG-2026-12-21-release-commit-blocked-by-required-checks: the release no longer commits back to `main`. The gates stay green because the committed values agree with each other, so whoever reads `state.yaml` gets an old number.

## Constraint

The fix must not push to `main` from the release, or the release breaks again.

## Fix

Story e95s05.

## Verify

- `bash scripts/test-release-config-no-push.sh`
