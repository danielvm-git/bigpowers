---
bug_id: BUG-2026-12-21-guard-config-command-values
status: fixed
severity: medium
scope: guard-git hook
title: "git config writes that define a command (core.pager, core.sshCommand, credential.helper) are allowed"
files_changed: "scripts/lib/git-argv.js, extensions/omp-hooks.ts, specs/verifications/fixtures/guard-git-normalize.yaml"
approach: "In classifyGit config, read value arguments as payloads"
risk_level: medium
commit_message: "fix(hooks): read the command values of git config writes"
---

# BUG-2026-12-21-guard-config-command-values

## Problem

**Actual:** `git config core.pager 'gh pr merge 1' && git log` is allowed although `git -c core.pager='gh pr merge 1' log` is blocked; core.sshCommand, credential.helper, core.hooksPath, sequence.editor, diff.external and core.fsmonitor are the same class.

**Expected:** The multi-word value of a git config write is read as command text, as `-c key=value` values are.

**Source:** Reviewer A, should-fix. Found by the blind reviewers in iteration 5 of the PR 275 review (`specs/verifications/REVIEW-e94-round5.md`). The review cap (5/5) was reached, so the owner decided to land PR 275 with this listed as a known limit of the hook (`docs/references/merge-by-risk.md`) and fix it as a follow-up. The branch ruleset with required status checks is the enforcement boundary.

**Security impact:** the hook is a best-effort barrier; this is a bypass of it (or, for a false positive, a block of safe work). The remote stays protected by the branch ruleset.

## Acceptance Criteria

- [x] Each reproduction above has a row in `specs/verifications/fixtures/guard-git-normalize.yaml` (or a test) that fails before the fix
- [x] The shell hook, the pi fallback hook and the TS guard agree on the new rows

## Fix

Every multi-word argument of `git config` is judged as command text, also after `--get` (which can be the value of another option). A leading `!` (`credential.helper '!cmd'`) is dropped first, here and in `-c key=value`. A single-word value (a script path, `core.hooksPath`) cannot be read.
