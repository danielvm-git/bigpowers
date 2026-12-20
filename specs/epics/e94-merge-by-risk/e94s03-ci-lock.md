# e94s03: A merge waits for checks that finished, green, on the exact head commit

<!-- story: e94s03 -->

PR #245 merged before its checks finished, and the ruleset on `main` requires nothing. This story makes the agent path refuse to merge on partial evidence.

## Requirements

### MODIFIED: merge-pr.sh merges when gh pr checks passes
**Before:** the script merges a low or medium PR as soon as `gh pr checks` exits 0.
**After:** the script waits for every check on the PR head to finish; it refuses when there are no checks, when only skipped checks exist, or when any check failed; it merges with `--match-head-commit` set to the head it verified, and does not retry if the head moved.

- `scripts/wait-for-ci.sh` MUST treat `cancelled`, `timed_out`, `startup_failure` and `action_required` as failures and MUST NOT report success with zero successful runs (BUG-2026-12-20-wait-for-ci-fail-open). It is the release gate `release-branch` step 7b uses, so the fix lands first and has its own test, `scripts/test-wait-for-ci.sh`.
- Exit codes MUST be: 0 merged, 1 blocked by CI, 2 timeout, 3 needs a human, 4 no checks, 5 head moved.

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
