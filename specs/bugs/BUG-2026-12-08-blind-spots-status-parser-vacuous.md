---
bug_id: BUG-2026-12-08-blind-spots-status-parser-vacuous
status: fixed
severity: medium
scope: check-blind-spots
title: "check-blind-spots never reads story status, so 4 of its 7 checks (verify-gap, test-gap, epic-orphan, bootstrap-testless) can never fire"
files_changed: "scripts/lib/blind-spots.js"
approach: "Read story status from execution-status.yaml `stories:` (as trace-stories does), then decide how to stage the new findings"
risk_level: medium
commit_message: "fix(blind-spots): read story status from execution-status stories"
---

# BUG-2026-12-08: blind-spots status parser is vacuous

Found while porting `blind-spots.py` to Node (BUG-2026-12-08-tier1-scripts-need-python). The port keeps
the behaviour on purpose, so its output matches the Python engine; this record tracks the real fix.

## Problem

`parseExecStatus` strips each line, then matches `^\s+(\S+):\s*"([^"]*)"` — a pattern that needs leading
whitespace, which a stripped line never has. It also only looks under `development_status:` (phase
metadata) and only accepts quoted values. The result is always `{}`, so:

- **verify-gap** (HIGH), **test-gap**, **epic-orphan**, **bootstrap-testless** (HIGH) never fire.
- Only stale-tag, double-tag and sc-gap run. On this repo: 1057 findings, 0 HIGH.

This is the same bug class as the trace gate's former `development_status:` read
(BUG-2026-07-03-trace-engine-vacuous-gate).

## Fix (applied 2026-12-20)

Read `stories.<id>.status` from execution-status.yaml with `loadYaml`, as `trace-stories.js` does.
Expect new HIGH findings (verify-gap for done stories without `specs/verifications/<id>-verify.yaml`),
which make `check-blind-spots.sh` exit 1: decide whether to fix the evidence gap or stage the check first.

## Verify

- A fixture with one `done` story and no verify file yields a `verify-gap` finding.

## Outcome

`parseExecStatus` now reads `stories.<id>.status` with `loadYaml`. Regression test:
`tests/test-blind-spots-status.sh` (done story without evidence → verify-gap; with evidence or todo → none).

On this repo the four checks now fire: 1487 findings (331 HIGH, 1005 MEDIUM, 151 LOW), up from
1057 / 0 HIGH. All 331 HIGH are verify-gap: done stories with no `specs/verifications/<id>-verify.yaml`
(277 in archived epics, 54 in live capsules). `check-blind-spots.sh` is not a CI gate, but the
completeness critic behind `gate-trace` counts HIGH findings as BLOCKER, so it now blocks until the
evidence gap is backfilled or baselined. Tracked as BUG-2026-12-20-done-stories-missing-verify-evidence.
