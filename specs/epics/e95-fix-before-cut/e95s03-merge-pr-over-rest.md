# e95s03: merge-pr.sh works where GraphQL is refused

<!-- story: e95s03 -->

Closes BUG-2026-12-28-merge-pr-needs-graphql.

## Requirements

### MODIFIED

- **Before:** the script reads the PR and its checks with `gh pr`. **After:** it MUST use REST (`gh api`) when GraphQL is refused, keeping the tiers, the wait for every check, the refusal of a PR with no checks, and the pin to the verified head.
- Any answer it cannot read MUST block the merge.

## Out of scope

- Changing which paths are low, medium or high.

## Acceptance

```bash
bash scripts/test-merge-pr.sh && bash scripts/test-merge-pr.sh --ci-lock && bash scripts/test-merge-guard-hook.sh
```

## Verification Script

1. In a cloud session, run `bash scripts/merge-pr.sh <docs-only PR> --dry-run`; it prints `low`.
