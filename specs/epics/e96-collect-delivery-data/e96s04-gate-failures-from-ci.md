# e96s04: Gate failures before green are recorded from CI

<!-- story: e96s04 -->

How often a gate fails before it passes is the cheapest quality signal the project already produces.

## Requirements

### ADDED

- The merge row MUST count failed check runs per gate across the commits of the PR.

## Out of scope

- Local Preflight failures.

## Acceptance

```bash
bash scripts/test-record-at-merge.sh --gates
```

## Verification Script

1. Merge a PR that failed once; its row names the gate.
