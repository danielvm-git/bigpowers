# Audit Code: e94 / e94s03 (CI lock)

audited_range: { base: 3b33d7365fbd1da1ec34cf4db685ecfaec7e3765, head: 349ac907f4bc2cc53ca4dbeb98e575dfe4bd136b, commits: 19 }

The last commit is the one that adds this file, the security review, the bug resolution and the status update.
Generated adapters, wiki pages and the replay file are renders and are not reviewed line by line.

**VERDICT: PASS** (4 items waived, stated below)

This is a self-review by the coding agent. No independent reviewer ran; `request-review` is the next step.

## What was executed

| Check | Command | Result |
|---|---|---|
| wait-for-ci tests | `bash scripts/test-wait-for-ci.sh` | 14 passed (7 failed before the fix) |
| merge-pr tests | `bash scripts/test-merge-pr.sh` | 45 passed (24 failed before the implementation) |
| CI-lock section only | `bash scripts/test-merge-pr.sh --ci-lock` | passed |
| Mutation run | 9 mutations of the new `merge-pr.sh` code | 9 killed, 0 survived (2 only by hanging; the run has a 45 s limit) |
| Real `gh` behaviour | `gh pr checks` on open PRs | no checks: exit 1 with empty stdout; green with skipped checks: exit 0 |
| Plan consistency, g12, g13, strict traceability, compliance | | pass |
| Full gates and drift on the committed state | `bash scripts/run-verification-gates.sh` | run after this commit; result in the summary |

Mutations: an unknown bucket counted as fine; skipped-only counted as green; no waiting while pending; no checks
accepted after the grace period; the head never re-read; a refused merge not told apart; the timeout never firing;
a failed check not fatal; `--dry-run` waiting like a real run.

## Supply Chain & Security

- PASS No new dependency.
- PASS No secret in the diff (the `sk-` pattern only matches the file name `risk-classifier.md`); no AI attribution footer; every subject is a Conventional Commit.
- PASS `--timeout` and `--interval` are whole numbers; `gh` and `git` run with argument arrays; no `eval`.
- PASS Fail closed: an unknown check bucket, no checks, only skipped checks, a moved head and a failed or unreadable PR all stop the merge.
- PASS Security review: `specs/security/REVIEW.md`.

## Scope and style

- PASS Scope: `merge-pr.sh`, `wait-for-ci.sh` and their tests; no hook or doctrine change.
- PASS Functions are 20 lines or fewer; `merge-pr.sh` is 143 lines and the largest test file 218, both under the 300-line cap.
- PASS The failing tests were committed first for both the bug (7 failures) and the lock (24 failures).
- PASS F.I.R.S.T: fast (the merge test takes 32 s, because the waiting cases use a 1 s interval), independent, repeatable, self-validating, timely.

## Found while building

- **BUG-2026-12-20-wait-for-ci-fail-open: fixed here** with the sweep artifact and the registry entry.
- **A mutation can hang the test.** Two mutations made the tests wait forever; the run needs a time limit. Recorded in the build notes, not in the product.
- **Plan deviation.** The plan said merge-pr would use `wait-for-ci.sh`. It polls `gh pr checks --json` instead, because that also sees external status checks and works for fork PRs. The spec says so under "Decisions made while building".

## Waived items

1. The wait is long (up to 25 minutes by default) inside one command. The doctrine story tells agents to run it in the background.
2. `wait-for-ci.sh` still reads workflow runs of a branch, not of a PR, and has no `--pr` mode. `release-branch` step 7b is unchanged apart from being fail-closed.
3. A check `neutral` in GitHub's own bucketing is whatever `gh` calls `pass` or `skipping`; this script trusts `gh`'s bucket.
4. The grace period for "no checks yet" is fixed at 60 seconds (or the timeout if shorter).

## CONVENTIONS.md compliance

- PASS Output under `specs/`, scripts under `scripts/`, no `gh issue create`, no direct GitHub REST call in the new code.
- PASS Story tags `# story: e94s03` are in the scripts and tests.

## Next

`request-review`, then e94s04 (the hook rule). The PR adds and changes scripts the policy marks high, so the human merges it.
