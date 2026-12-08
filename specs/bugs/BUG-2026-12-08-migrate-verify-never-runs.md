---
bug_id: BUG-2026-12-08-migrate-verify-never-runs
status: fixed
severity: high
scope: migrate-version
title: "migrate-version never ran a bundle's verify: commands (and crashed on v1.x upgrades); its final gate validated the bigpowers package's specs, not the project's"
files_changed: "scripts/lib/migrate-bundle.js, scripts/lib/migrate-version-post.sh"
approach: "Read the bundle's top-level verify: list; pass $SPECS_DIR to validate-specs-yaml.sh"
risk_level: medium
commit_message: "fix(migrate): run bundle verify lists; validate the project's specs"
---

# BUG-2026-12-08: migrate-version verify never runs

Found while porting migrate-version to Node (BUG-2026-12-08-tier1-scripts-need-python).

## Problem

1. **Verify never ran.** The executor read verify commands from `actions_needed[].verify`. Every bundle
   (m1, m2) lists action *names* under `actions_needed` and its checks under a top-level `verify:` list.
   The Python reader called `.get()` on those strings, crashed, and `set -e` stopped migrate-version
   right after m1's transforms: a v1.x upgrade never stamped the version, ran m2, or wrote a report.
2. **Final gate checked the wrong tree.** `migrate-version-post.sh` ran `validate-specs-yaml.sh` with no
   argument, so it validated `$SCRIPT_DIR/../specs`: the bigpowers package itself under `--project` or a
   global install, not the migrated project.

## Fix

- `migrate-bundle.js verifies` reads the top-level `verify:` list (and object-form
  `actions_needed[].verify`, if a bundle ever uses it). The dry run previews the same list.
- `validate-specs-yaml.sh "$SPECS_DIR"`.

Result on `tests/fixtures/v1.x-project`: the upgrade runs to the end; all 12 bundle verifies run and pass.

## Still open (logged, not fixed here)

With the gate pointed at the project, it reports real migration-content gaps:

- v1.x: m1's `convert_md_to_yaml` heuristics leave `release-plan.yaml` without `release`/`epics`, and the
  inline template leaves `execution-status.yaml` without `development_status`.
- v2.0.0 fixture: `release-plan.yaml` names `epics/e01-auth.yaml`, which does not exist.
- The registry lists m3-epic-capsule and m4-cycle-times, but their bundle files do not exist (skipped).
- m1 sets `handoff.context` to the literal text `$(date -Iseconds)`; nothing expands it.

## Verify

- `bash tests/run-golden-migrate-version.sh`
- `node scripts/lib/migrate-bundle.js verifies specs/migrations/m1-yaml-cockpit.okf.md | grep -q 'test -f specs/state.yaml'`
