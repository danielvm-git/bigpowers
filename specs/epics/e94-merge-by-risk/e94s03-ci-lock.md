# e94s03: A merge waits for checks that finished, green, on the exact head commit

<!-- story: e94s03 -->

PR #245 merged before its checks finished, and the ruleset on `main` requires nothing. This story makes the agent path refuse to merge on partial evidence.

## Requirements

### MODIFIED: merge-pr.sh merges when gh pr checks passes
**Before:** the script merges a low or medium PR as soon as `gh pr checks` exits 0, and stops with exit 1 if anything is pending.
**After:** the script polls `gh pr checks --json name,bucket` until nothing is pending (`--timeout`, default 1500 s; `--interval`, default 30 s). It stops at once on a failed, cancelled or unknown check (exit 1), refuses a PR with no checks (exit 4, after at most 60 s for CI to start) or with only skipped checks (exit 4), re-reads the head just before merging (exit 5 if it moved) and merges with `--match-head-commit` set to the head it verified. A merge that GitHub rejects is tried once, and exit 5 if the head moved in the meantime.

- Exit codes MUST be: 0 merged, 1 blocked, 2 timeout, 3 needs a human, 4 no checks or nothing passed, 5 head moved, 64 usage.
- A high PR MUST be handed over before any check is polled. `--dry-run` MUST NOT wait.
- `scripts/wait-for-ci.sh` MUST treat `cancelled`, `timed_out`, `startup_failure`, `action_required` and anything unknown as failures and MUST NOT report success with zero successful runs (BUG-2026-12-20-wait-for-ci-fail-open). It is the release gate `release-branch` step 7b uses, so it has its own test, `scripts/test-wait-for-ci.sh`.

## Decisions made while building

- merge-pr.sh does not call `wait-for-ci.sh`. `gh pr checks` also reports external status checks and works for PRs from forks; `wait-for-ci.sh` only sees workflow runs on a branch. Both are now fail-closed.

## Out of scope

- Changing the GitHub ruleset; the reference doc recommends it as an owner action.

## Acceptance

```bash
bash scripts/test-merge-pr.sh --ci-lock && echo OK
```

## Verification Script

1. In the test, make the shim report a pending check that turns green after two polls; the script merges once.
2. Make the shim report zero checks; the script exits 4 and never merges.
3. Make the merge call answer "head commit mismatch"; the script exits 5 and does not call again.
