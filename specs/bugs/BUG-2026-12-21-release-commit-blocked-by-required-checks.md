---
bug_id: BUG-2026-12-21-release-commit-blocked-by-required-checks
status: fixed
severity: high
scope: release
title: "The release commit to main is rejected once the main ruleset requires green status checks"
files_changed: ".releaserc.json, scripts/test-release-config-no-push.sh, scripts/lib/golden-suite-gates.sh, scripts/sync-version-mirrors.sh, .github/SEMANTIC-RELEASE.md, .github/SETUP.md, .github/CONVENTIONAL-COMMITS.md"
approach: "Publish without committing back: drop @semantic-release/git and @semantic-release/changelog; the version is stamped in the CI workspace for the npm package; a gate fails if a plugin that writes to the branch returns"
risk_level: high
commit_message: "fix(release): publish without committing back to main"
---

# BUG-2026-12-21-release-commit-blocked-by-required-checks

## Problem

**Actual:** On 2026-12-21 the owner added a `required_status_checks` rule (verification-gates, story-verify,
skill-verify, sync) to the `main` ruleset `default-branch-gate`, with no bypass for GitHub Actions. The
Release workflow runs `@semantic-release/git`, which pushes `chore(release): X [skip ci]` to `main` with
`GITHUB_TOKEN`. That commit has no status checks, so the ruleset rejects the push and every release fails
after the tag step.

**Expected:** A release publishes to npm and creates the tag and the GitHub release without pushing a commit
to `main`.

**Reproduce:** with the old `.releaserc.json`, `bash scripts/test-release-config-no-push.sh` fails with
"@semantic-release/git is configured".

**Security impact:** none; the fix keeps the ruleset without a bypass.

## Fix

- `.releaserc.json`: no `@semantic-release/git`, no `@semantic-release/changelog`. `sync-version-mirrors.sh`
  still stamps `package.json` and its mirrors in the CI workspace, so the npm package carries the version.
- The version fields on `main` (`package.json`, `specs/state.yaml`, the Gemini and pi manifests) keep the
  last committed value; they agree with each other, so the version-gap gates stay green. `CHANGELOG.md`
  stops at the last release that committed it; the GitHub releases are the record.
- `scripts/test-release-config-no-push.sh` (golden gate `release-no-push`) fails if a plugin that commits
  or pushes to the branch comes back.

## Acceptance Criteria

- [x] `.releaserc.json` has no plugin that commits or pushes to `main`
- [x] A gate fails when one is added back (self-tested)
- [x] The first release after this lands publishes to npm with no push to `main` (2.100.0, 2026-12-21)
