---
bug_id: BUG-2026-12-21-guard-heredoc-body-false-positive
status: fixed
severity: low
scope: guard-git hook
title: "A quoted heredoc body is judged as commands even when it only feeds a commit or PR message"
files_changed: "scripts/lib/git-argv.js, extensions/omp-hooks.ts, specs/verifications/fixtures/guard-git-normalize.yaml, hooks/pre-tool-use.sh, hooks/pre/bash.sh, scripts/test-guard-git-normalize.js"
approach: "Read a heredoc body as commands only when its consumer runs it"
risk_level: medium
commit_message: "fix(hooks): read a quoted heredoc body as data when nothing runs it"
---

# BUG-2026-12-21-guard-heredoc-body-false-positive

## Problem

**Actual:** The usual `git commit -m "$(cat <<'EOF' ... EOF)"` form is blocked when the message names `gh pr merge` or a force push; `gh pr create --body-file - <<EOF` too. This repository's own commit messages hit it.

**Expected:** The body of a quoted-delimiter heredoc is data unless it feeds a shell, a runner or gh api.

**Source:** Reviewers A and B, should-fix / consider. Found by the blind reviewers in iteration 5 of the PR 275 review (`specs/verifications/REVIEW-e94-round5.md`). The review cap (5/5) was reached, so the owner decided to land PR 275 with this listed as a known limit of the hook (`docs/references/merge-by-risk.md`) and fix it as a follow-up. The branch ruleset with required status checks is the enforcement boundary.

**Security impact:** the hook is a best-effort barrier; this is a bypass of it (or, for a false positive, a block of safe work). The remote stays protected by the branch ruleset.

## Acceptance Criteria

- [x] Each reproduction above has a row in `specs/verifications/fixtures/guard-git-normalize.yaml` (or a test) that fails before the fix
- [x] The shell hook, the pi fallback hook and the TS guard agree on the new rows

## Fix

A heredoc body is text only when a known command takes it as a message: `git commit`, `git tag`, `gh pr create/edit/comment/review`, `gh issue create/edit/comment`, with known options, as `-F -` or as a quoted `"$(cat <<EOF)"`. The command must not be in a group or a substitution, its output may only go to `/dev/null` or to `tail`, `head`, `grep`, `cat`, `wc`, and nothing else in the script may redefine a program or run stored text. Everything else is judged as before. The substitutions of an unquoted body are always judged, also after a `#` in it (they were missed there before).

The commit-subject check of the three hooks reads the first line of the heredoc instead of `$(cat <<'EOF'`.
