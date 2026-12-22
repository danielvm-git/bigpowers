---
bug_id: BUG-2026-12-21-guard-git-runner-commands
status: fixed
severity: medium
scope: guard-git hook
title: "Other git commands that run or push are not judged (difftool -x, filter-branch, send-pack, subtree push)"
files_changed: "scripts/lib/git-argv.js, extensions/omp-hooks.ts, specs/verifications/fixtures/guard-git-normalize.yaml"
approach: "Extend gitPayloads and the push rules in both engines"
risk_level: medium
commit_message: "fix(hooks): judge the commands of difftool, filter-branch and send-pack"
---

# BUG-2026-12-21-guard-git-runner-commands

## Problem

**Actual:** `git difftool -x 'gh pr merge 1'`, `git difftool --extcmd=...`, `git filter-branch --tree-filter 'gh pr merge 1'`, `git send-pack --force origin main` and `git subtree push --prefix=x origin main` are allowed.

**Expected:** Their commands are read as payloads, and send-pack and subtree push follow the push rules.

**Source:** Reviewers A and B, should-fix. Found by the blind reviewers in iteration 5 of the PR 275 review (`specs/verifications/REVIEW-e94-round5.md`). The review cap (5/5) was reached, so the owner decided to land PR 275 with this listed as a known limit of the hook (`docs/references/merge-by-risk.md`) and fix it as a follow-up. The branch ruleset with required status checks is the enforcement boundary.

**Security impact:** the hook is a best-effort barrier; this is a bypass of it (or, for a false positive, a block of safe work). The remote stays protected by the branch ruleset.

## Acceptance Criteria

- [x] Each reproduction above has a row in `specs/verifications/fixtures/guard-git-normalize.yaml` (or a test) that fails before the fix
- [x] The shell hook, the pi fallback hook and the TS guard agree on the new rows

## Fix

`difftool -x/--extcmd` (glued, grouped and abbreviated forms), the `--*-filter` and `--setup` options of `filter-branch` and `rebase -ix` are payloads. `send-pack` and `subtree push` follow the push rules; `send-pack` without refs or with `--stdin` counts as a push of all branches.
