---
bug_id: BUG-2026-12-21-guard-substitution-quote-drift
status: fixed
severity: high
scope: guard-git hook
title: "A quote or ) nested inside a double-quoted `$(...)` puts the guard out of step with bash"
files_changed: "scripts/lib/git-argv.js, extensions/omp-hooks.ts, specs/verifications/fixtures/guard-git-normalize.yaml"
approach: "Reuse the tokenizer state to find the closing parenthesis; add parity rows"
risk_level: medium
commit_message: "fix(hooks): end a quoted substitution where bash ends it"
---

# BUG-2026-12-21-guard-substitution-quote-drift

## Problem

**Actual:** `closingParen` skips single quotes only, so `echo "$(echo ")")" ; gh pr merge 1`, `x="$(echo ")")"; git push --force origin feat` and `echo "$(echo $'\'')"; gh pr merge 1` are allowed while bash runs the trailing command.

**Expected:** The end of a substitution is found with the same quote state machine the tokenizer uses (double quotes, `$'...'`, escapes, nested `$(`, backticks, comments).

**Source:** Reviewer A, must-fix. Found by the blind reviewers in iteration 5 of the PR 275 review (`specs/verifications/REVIEW-e94-round5.md`). The review cap (5/5) was reached, so the owner decided to land PR 275 with this listed as a known limit of the hook (`docs/references/merge-by-risk.md`) and fix it as a follow-up. The branch ruleset with required status checks is the enforcement boundary.

**Security impact:** the hook is a best-effort barrier; this is a bypass of it (or, for a false positive, a block of safe work). The remote stays protected by the branch ruleset.

## Acceptance Criteria

- [x] Each reproduction above has a row in `specs/verifications/fixtures/guard-git-normalize.yaml` (or a test) that fails before the fix
- [x] The shell hook, the pi fallback hook and the TS guard agree on the new rows

## Fix

The same reader that reads the command line reads the commands of a `$(...)` and returns where it ends, so quotes, comments, heredocs and `case` patterns inside it cannot move the end. An unterminated quote is read as text, so it hides nothing.

Both engines were compared with bash 5.2 on generated commands (argv logged by a stub `git` and `gh`); the drifts found that way have rows of their own (`round 5: found by the comparison with bash`).
