---
bug_id: BUG-2026-12-21-guard-parameter-expansion-quotes
status: fixed
severity: high
scope: guard-git hook
title: "Quotes inside a double-quoted `${...}` put the guard out of step with bash"
files_changed: "scripts/lib/git-argv.js, extensions/omp-hooks.ts, specs/verifications/fixtures/guard-git-normalize.yaml"
approach: "Model ${...} in consumeQuoted of both engines; add parity rows"
risk_level: medium
commit_message: "fix(hooks): read parameter expansions inside double quotes"
---

# BUG-2026-12-21-guard-parameter-expansion-quotes

## Problem

**Actual:** `echo "${x:-'"'}" ; gh pr merge 1` is allowed; bash pairs the quotes inside `${...}` on its own terms and runs the merge.

**Expected:** A `${...}` body inside double quotes is read with nested quote pairing, or the command is blocked when the quote state is uncertain.

**Source:** Reviewer A, must-fix. Found by the blind reviewers in iteration 5 of the PR 275 review (`specs/verifications/REVIEW-e94-round5.md`). The review cap (5/5) was reached, so the owner decided to land PR 275 with this listed as a known limit of the hook (`docs/references/merge-by-risk.md`) and fix it as a follow-up. The branch ruleset with required status checks is the enforcement boundary.

**Security impact:** the hook is a best-effort barrier; this is a bypass of it (or, for a false positive, a block of safe work). The remote stays protected by the branch ruleset.

## Acceptance Criteria

- [x] Each reproduction above has a row in `specs/verifications/fixtures/guard-git-normalize.yaml` (or a test) that fails before the fix
- [x] The shell hook, the pi fallback hook and the TS guard agree on the new rows

## Fix

`${...}` is read with its own quote pairing. When single quotes in the word would move the end in another shell, the command is blocked as uncertain.

Both engines were compared with bash 5.2 on generated commands (argv logged by a stub `git` and `gh`); the drifts found that way have rows of their own (`round 5: found by the comparison with bash`).
