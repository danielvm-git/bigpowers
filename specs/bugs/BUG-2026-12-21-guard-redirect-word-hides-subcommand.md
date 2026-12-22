---
bug_id: BUG-2026-12-21-guard-redirect-word-hides-subcommand
status: fixed
severity: high
scope: guard-git hook
title: "A redirect word before the subcommand hides a gh or git subcommand from the guard"
files_changed: "scripts/lib/git-argv.js, extensions/omp-hooks.ts, specs/verifications/fixtures/guard-git-normalize.yaml"
approach: "Strip redirect words in gitInvocations/ghInvocations in scripts/lib/git-argv.js and extensions/omp-hooks.ts; add parity rows"
risk_level: medium
commit_message: "fix(hooks): read argv after removing redirect words"
---

# BUG-2026-12-21-guard-redirect-word-hides-subcommand

## Problem

**Actual:** The engine reads the first word that does not start with `-` as the git subcommand or the gh positional. Bash removes redirects from argv first, so `gh 2>/dev/null pr merge 1`, `gh >/dev/null pr merge 1`, `gh pr 2>/dev/null merge 1`, `git 2>/dev/null push --force origin feat` and `git >/dev/null reset --hard` all run, and all three hooks allow them.

**Expected:** Redirect words (`[n]<x`, `[n]>x`, `>>`, `<>`, `&>`, `>&`, and a bare redirect operator with the word after it) are dropped before the subcommand and positionals are read.

**Source:** Reviewer B, must-fix. Found by the blind reviewers in iteration 5 of the PR 275 review (`specs/verifications/REVIEW-e94-round5.md`). The review cap (5/5) was reached, so the owner decided to land PR 275 with this listed as a known limit of the hook (`docs/references/merge-by-risk.md`) and fix it as a follow-up. The branch ruleset with required status checks is the enforcement boundary.

**Security impact:** the hook is a best-effort barrier; this is a bypass of it (or, for a false positive, a block of safe work). The remote stays protected by the branch ruleset.

## Acceptance Criteria

- [x] Each reproduction above has a row in `specs/verifications/fixtures/guard-git-normalize.yaml` (or a test) that fails before the fix
- [x] The shell hook, the pi fallback hook and the TS guard agree on the new rows

## Fix

The reader keeps each redirect (operator, descriptor and target) as one marked token behind the words of its command, so the subcommand, flags and positionals are read from argv alone.

Both engines were compared with bash 5.2 on generated commands (argv logged by a stub `git` and `gh`); the drifts found that way have rows of their own (`round 5: found by the comparison with bash`).
