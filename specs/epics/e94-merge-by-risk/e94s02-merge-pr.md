# e94s02: The agent merges a low or medium PR with green CI and hands a high one to the human

<!-- story: e94s02 -->

Today the agent merges any PR once its own gates pass. This story adds the one sanctioned way to merge and makes the tier decide who presses the button.

## Requirements

### ADDED

- `scripts/merge-pr.sh <pr> [--dry-run]` MUST classify the PR with `classify-pr-risk.sh --pr`.
- For `high`, it MUST NOT call `gh pr merge`; it MUST print the files and rules behind the tier and the exact command for the human, and exit 3.
- For `low` and `medium`, it MUST merge with `--squash` only when `gh pr checks` exits 0.
- `--dry-run` MUST print the decision and never merge.
- A classifier error MUST be handled as `high`.
- The test's `gh` shim MUST also answer `gh api repos/{owner}/{repo}/pulls/N/files`, so the real classifier runs end to end instead of being stubbed.

## Decisions to confirm

- Exit 3 means "needs a human" and is not a failure of the run; the agent reports it and stops.

## Out of scope

- Waiting for pending checks and pinning the head commit (e94s03); denying other merge routes (e94s04).

## Acceptance

```bash
bash scripts/test-merge-pr.sh && echo OK
```

## Verification Script

1. Run `bash scripts/merge-pr.sh <a docs-only PR> --dry-run`; it prints `low` and "would merge".
2. Run it on a PR that edits `hooks/`; it prints `high`, the reasons and the human command, and exits 3.
3. Confirm with the test's `gh` shim log that no merge call happened in step 2.
