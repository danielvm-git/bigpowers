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

Story e95s05. Inside a git checkout the version comes from the highest release tag (`vX.Y.Z`), through
`scripts/lib/cli-version.js`; an installed package has no `.git` of its own and still answers with its
`package.json`, so a package under `node_modules` never picks up its project's tags.

Readers moved to the tag: the CLI banner and `--version`, `check-spec-version-gap.sh` (the installed version),
the migration "installed version", the cockpit dashboard, and the Allure build name. The stale mirrors
`bigpowers_version` and `release.last_tag` are removed from `specs/state.yaml`. The release path is unchanged: it
reads `package.json` directly, because during a release that is the version being published, and it still commits
nothing to `main`.

`check-spec-version-gap.sh` treats bigpowers' own `specs/` as the reference for the format: it carries no stamp
(the version moves on every release and the release does not commit), so checking it against the version would only
compare a stale number with a fresh one.

## Not changed

- `specs/release-plan.yaml` `release.version` still reads 2.99.3. The validator requires the field and user projects
  use it as their plan's version; the dashboards and Allure no longer read it first. Removing or relaxing it is a
  schema change for every project.
- `package.json` `version` (publish-time) and the generated manifests that copy it are unchanged.
- `validate-tombstones.sh` and `tombstone-skill.sh` compare against `package.json` `version`, which lags in a checkout.

## Verify

- `bash tests/test-repo-version.sh`
- `bash scripts/test-release-config-no-push.sh`
- `bash scripts/check-spec-version-gap.sh --skip-block`
