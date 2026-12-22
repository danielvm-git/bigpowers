---
bug_id: BUG-2026-12-21-guard-branch-switch-in-command
status: fixed
severity: high
scope: guard-git hook
title: "A branch switch earlier in the same command is not tracked by the protected-branch rules"
files_changed: "scripts/lib/git-argv.js, extensions/omp-hooks.ts, scripts/test-guard-git-normalize.js, specs/verifications/fixtures/guard-git-normalize.yaml, docs/references/merge-by-risk.md"
approach: "Track the branch through the segments in classify(); add parity rows"
risk_level: medium
commit_message: "fix(hooks): follow a branch switch inside one command"
---

# BUG-2026-12-21-guard-branch-switch-in-command

## Problem

**Actual:** From a feature branch, `git checkout main && git commit -m 'fix: x'`, `git switch main; git commit`, `git checkout main && git push`, `git branch -M feat main && git push -u origin HEAD` are allowed: every commit and push is judged against the branch from before the command ran.

**Expected:** After a segment runs `checkout`, `switch` or `branch -m|-M` with a literal target, later commits and HEAD or no-refspec pushes are judged on that target; an unreadable target blocks.

**Source:** Reviewer A, must-fix. Found by the blind reviewers in iteration 5 of the PR 275 review (`specs/verifications/REVIEW-e94-round5.md`). The review cap (5/5) was reached, so the owner decided to land PR 275 with this listed as a known limit of the hook (`docs/references/merge-by-risk.md`) and fix it as a follow-up. The branch ruleset with required status checks is the enforcement boundary.

**Security impact:** the hook is a best-effort barrier; this is a bypass of it (or, for a false positive, a block of safe work). The remote stays protected by the branch ruleset.

## Acceptance Criteria

- [x] Each reproduction above has a row in `specs/verifications/fixtures/guard-git-normalize.yaml` (or a test) that fails before the fix
- [x] The shell hook, the pi fallback hook and the TS guard agree on the new rows

## Fix

The protected rules no longer judge the session's branch. A walk over the command (`BranchTracker` and `Walk` in both engines) keeps every state the shell can be in (directory, `GIT_DIR`, the branch each repository was left on) and judges each commit and push in the states that reach it. `checkout`, `switch` (also `-`, `-b/-c`, `--track`, `--detach`) and `branch -m|-M` move the branch; a path checkout, `--help` and text do not. Behind `&&` only the success counts, behind `;` also the failure. An unreadable target blocks a later commit or push that depends on it, nothing else.

The walk was compared with bash on 6000 generated scripts (a stub `git` logged the branch of every commit and push) and allowed none that reached main. An earlier run found one drift, a background switch that ends after later commands ran; it is listed in the known limits.
