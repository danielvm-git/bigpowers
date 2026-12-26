---
bug_id: BUG-2026-12-21-guard-directory-change-forms
status: fixed
severity: medium
scope: guard-git hook
title: "Only the plain `cd dir` form moves the protected-branch rules to another repository"
files_changed: "scripts/lib/git-argv.js, extensions/omp-hooks.ts, scripts/test-guard-git-normalize.js, specs/verifications/fixtures/guard-git-normalize.yaml, docs/references/merge-by-risk.md"
approach: "Read cd options, pushd, builtin/command, compound-command keywords, GIT_DIR and --git-dir in gitInvocations; fail closed on unresolved targets"
risk_level: medium
commit_message: "fix(hooks): follow every literal directory change of a git command"
---

# BUG-2026-12-21-guard-directory-change-forms

## Problem

**Actual:** `pushd M`, `cd -P M`, `cd -- M`, `builtin cd M`, a `cd` inside `{ }` or after `if`/`then`, `GIT_DIR=M/.git git commit` and `git --git-dir=M/.git --work-tree=M commit` are judged on the session branch, so a commit or push on main in M is allowed.

**Expected:** These forms move the judgement to M; a target that cannot be resolved blocks instead of falling back to the session branch.

**Source:** Reviewers A and B, must-fix / should-fix. Found by the blind reviewers in iteration 5 of the PR 275 review (`specs/verifications/REVIEW-e94-round5.md`). The review cap (5/5) was reached, so the owner decided to land PR 275 with this listed as a known limit of the hook (`docs/references/merge-by-risk.md`) and fix it as a follow-up. The branch ruleset with required status checks is the enforcement boundary.

**Security impact:** the hook is a best-effort barrier; this is a bypass of it (or, for a false positive, a block of safe work). The remote stays protected by the branch ruleset.

## Acceptance Criteria

- [x] Each reproduction above has a row in `specs/verifications/fixtures/guard-git-normalize.yaml` (or a test) that fails before the fix
- [x] The shell hook, the pi fallback hook and the TS guard agree on the new rows

## Fix

The same walk follows `cd` with its options, `cd -`, `pushd`, `popd`, `builtin`/`command cd`, compound commands and functions, `GIT_DIR` (a prefix, `env`, `export`) and `--git-dir`. A subshell, a pipeline part, a background list and a child shell restore the directory. A target built at run time or a directory that is no repository yet blocks a commit or push that depends on its branch; `cd "$(git rev-parse --show-toplevel)"` and `$HOME` are resolved.

The walk was compared with bash on 6000 generated scripts (a stub `git` logged the branch of every commit and push) and allowed none that reached main. An earlier run found one drift, a background switch that ends after later commands ran; it is listed in the known limits.
