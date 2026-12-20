# Audit Code: e94 / e94s02 (merge-pr.sh)

audited_range: { base: 3b33d7365fbd1da1ec34cf4db685ecfaec7e3765, head: ea7890b6217800b11638f8fb50702ad691a869f1, commits: 14 }

The last commit is the one that adds this file, the security review and the status update.
Generated adapters, wiki pages and the replay file are renders and are not reviewed line by line.

**VERDICT: PASS** (3 items waived, stated below)

This is a self-review by the coding agent. No independent reviewer ran; `request-review` is the next step.

## What was executed

| Check | Command | Result |
|---|---|---|
| Story tests | `bash scripts/test-merge-pr.sh` | 22 passed |
| Checks gate | `bash scripts/test-merge-pr.sh --checks-gate` | 4 passed |
| Mutation run | 7 mutations of `merge-pr.sh` | 6 killed (one only after a test was added); 1 hit a redundant fallback, removed instead of tested |
| Real PR, dry run | `merge-pr.sh 270 --dry-run`, `merge-pr.sh 264 --dry-run` | #270 handed to the human (policy not on `main` yet); #264 refused as not open |
| Plan consistency, g12, g13, strict traceability, compliance | | pass |
| Full gates and drift on the committed state | `bash scripts/run-verification-gates.sh` | run after this commit; result in the summary |

### Mutation run

Each mutation was applied in place with `perl -pi`, the tests ran, and the file was restored from git.
Five died at once (judge by the working tree, drop the head pin, skip the checks gate, treat high as
mergeable, merge a draft). One survived: treating an unknown tier as low. It exposed a missing test
(a classifier that gives no verdict), which was added, and the mutation now dies. A second mutation
touched a redundant jq fallback; the fallback was removed instead of tested, leaving one fail-closed
point.

## Supply Chain & Security

- PASS No new dependency. Uses `gh`, `git` and `jq`, which the repository already requires.
- PASS No secret in the diff; no AI attribution footer; every subject is a Conventional Commit.
- PASS Every external value is checked before use: the PR number is digits only, the base branch matches a
  strict pattern and cannot start with `-`, the head commit is 40 hex characters. `gh` and `git` run with
  argument arrays; no `eval`, no string-built commands.
- PASS Fail closed: no readable policy, no verdict, an unknown tier or a failed fetch gives the high path.
- PASS Security review: `specs/security/REVIEW.md`.

## Scope and style

- PASS Scope: `merge-pr.sh` and its test only; no hook, no doctrine change (e94s04, e94s05).
- PASS Functions are 20 lines or fewer; `merge-pr.sh` is 107 lines, the test 150.
- PASS The failing test was committed first (21 failures), the implementation second.
- PASS F.I.R.S.T: fast (no network, a fake `gh`), independent (a temp repo and fixtures per run), repeatable, self-validating, timely.

## Found while building

- **BUG-2026-12-20-wait-for-ci-fail-open (logged, fix scheduled in e94s03).** `wait-for-ci.sh` exits 0 and
  prints "All 0 workflow(s) passed" when every run was cancelled or timed out. Reproduced with a `gh` shim.
  It is the gate `release-branch` step 7b uses, so it is fixed first in the story that depends on it.
- **Bootstrap behaviour.** Until `specs/risk-paths.yaml` is on `main`, every PR reads as high, because the
  policy is taken from the base branch. This is correct, and the doctrine story documents it.

## Waived items

1. Only `gh pr checks`' exit code is used, so a PR with only skipped checks counts as green. e94s03 requires one passed check.
2. The moved-head path (`--match-head-commit` rejected by GitHub) is not unit-tested here; the pin itself is. e94s03 adds exit 5 and its test.
3. The script does not wait for pending checks; it stops with exit 1. e94s03 adds the wait.

## CONVENTIONS.md compliance

- PASS Output under `specs/`, scripts under `scripts/`, no `gh issue create`, no direct GitHub REST call in this script.
- PASS Story tags `# story: e94s02` are in the script and its test.

## Next

`request-review`, then e94s03. This branch adds `scripts/merge-pr.sh`, which the policy marks high, so the human merges the PR.
