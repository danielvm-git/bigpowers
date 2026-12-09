---
bug_id: BUG-2026-12-09-okf-rejects-audit-pass-warn
status: fixed
severity: medium
scope: okf-bundles gate / audit-compliance
title: "The OKF validator rejects gate_status pass-warn, so a compliance score of 94-96 turns verification-gates red"
files_changed: "scripts/lib/validate-okf-kinds.sh, tests/test-okf-gate-status.sh, scripts/lib/sync-render.sh"
approach: "Accept pass-warn in the validator; test that every status the audit can emit validates; delete the dead bash render_okf_concept"
risk_level: low
commit_message: "fix(okf): accept the pass-warn gate_status the audit writes"
---

# BUG-2026-12-09: OKF validator rejects the audit's pass-warn status

Found by CI on PR #252 (`verification-gates`, gate `okf-bundles`).

## Problem

`audit-compliance-report.sh` writes `gate_status: "pass-warn"` when the compliance score is 94-96 (a thin
margin: it still exits 0). `validate-okf-kinds.sh` only allowed `pass|fail|concerns|waived`, so the report
the same job had just written failed `okf-bundles`:

`FAIL audit-2026-12-09.okf.md: invalid gate_status 'pass-warn'`

`main` scored 97 (2 failing scenarios), so it never hit the band. PR #252 added a third failing scenario
(dead code, below), the score fell to 96, and the two scripts disagreed. The next score drop would have done
the same on any branch.

## Cause of the third failure

`scripts/lib/sync-render.sh` still held a bash `render_okf_concept`. Nothing calls it; the OKF concept page is
rendered by `srp-engine.js` now. The dead-code check (G9, F4) had not flagged it before because the deleted
Python module defined a function of the same name, which counted as a caller.

## Fix

- `validate-okf-kinds.sh`: `pass-warn` is a valid `gate_status` (a `case`, not a substring `grep -w`).
- `tests/test-okf-gate-status.sh` (golden gate `okf-gate-status`): every status `audit_gate_status` can return
  validates, the `pass-warn` band still exists, and an unknown status is still rejected.
- Deleted the dead bash `render_okf_concept` from `sync-render.sh`. Score back to 97.

## Still open

The compliance score has no headroom: two scenarios already fail on `main` (the 300-line file limit and G28,
complex boolean logic). One more failure puts every branch back into the warn band.

## Verify

- `bash tests/test-okf-gate-status.sh`
- `bash specs/verifications/steps/and-dead-code-and-unused-functions-should-be-removed-g9-f4.sh`
