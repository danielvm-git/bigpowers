---
bug_id: BUG-2026-12-21-squash-adds-ai-coauthor
status: fixed
severity: medium
scope: git-attribution
title: "A squash merge adds an AI Co-authored-by trailer to main when the branch commits carry an AI identity"
files_changed: "tests/test-no-ai-coauthors.sh"
approach: "Fail the no-ai-coauthors gate on the branch when any commit's author or committer is an AI identity, so the trailer can't be produced at merge time"
risk_level: low
commit_message: "fix(tests): fail on AI-authored commits before squash merge"
---

# BUG-2026-12-21-squash-adds-ai-coauthor

## Problem

**Actual:** PR #274's commits were authored as `Claude <noreply@anthropic.com>`. Their messages had no
trailer, so `test-no-ai-coauthors.sh` passed on the PR. GitHub's squash merge then appended
`Co-authored-by: Claude <noreply@anthropic.com>` to the merge commit e422e3c0, and the gate failed on `main`
(verification-gates red; the Release job was skipped for that push).

**Expected:** The gate fails on the pull request, before the merge, when a commit carries an AI identity.

**Reproduce:** `bash tests/test-no-ai-coauthors.sh --self-test`: the "AI-authored commit fails" case
commits as `Claude <noreply@anthropic.com>` with a clean message and expects a failure.

**Security impact:** none.

## Fix

- `tests/test-no-ai-coauthors.sh` also fails when a commit in the range has an author or committer
  e-mail matching `noreply@anthropic.com`, with a self-test case.
- Main's history is not rewritten (no force push). The next commit on `main` moves the main-push range
  (`HEAD~1..HEAD`) past e422e3c0, which turns the gate green and lets the Release run.

## Acceptance Criteria

- [x] Self-test covers an AI-authored commit with a clean message
- [ ] `main` CI is green after this fix lands
