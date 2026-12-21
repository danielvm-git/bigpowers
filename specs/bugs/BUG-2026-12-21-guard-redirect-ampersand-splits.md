---
bug_id: BUG-2026-12-21-guard-redirect-ampersand-splits
status: open
severity: high
scope: guard-git hook
title: "The & or | inside a redirect (2>&1, >&2, &>, >|) is read as a command separator"
files_changed: "(none yet)"
approach: "Recognize the redirect operators in readOperator/consume in both engines; add parity rows"
risk_level: medium
commit_message: "fix(hooks): read redirect operators that contain & or |"
---

# BUG-2026-12-21-guard-redirect-ampersand-splits

## Problem

**Actual:** `git push 2>&1 --force origin feat`, `git reset >&2 --hard`, `git reset &>/dev/null --hard`, `git reset >| out --hard` and `gh >&2 pr merge 1` are allowed: the flags after the redirect land in a new segment.

**Expected:** `>&`, `<&`, `&>`, `&>>` and `>|` are read as redirect operators, not as `&` or `|`.

**Source:** Reviewer B, must-fix. Found by the blind reviewers in iteration 5 of the PR 275 review (`specs/verifications/REVIEW-e94-round5.md`). The review cap (5/5) was reached, so the owner decided to land PR 275 with this listed as a known limit of the hook (`docs/references/merge-by-risk.md`) and fix it as a follow-up. The branch ruleset with required status checks is the enforcement boundary.

**Security impact:** the hook is a best-effort barrier; this is a bypass of it (or, for a false positive, a block of safe work). The remote stays protected by the branch ruleset.

## Acceptance Criteria

- [ ] Each reproduction above has a row in `specs/verifications/fixtures/guard-git-normalize.yaml` (or a test) that fails before the fix
- [ ] The shell hook, the pi fallback hook and the TS guard agree on the new rows
