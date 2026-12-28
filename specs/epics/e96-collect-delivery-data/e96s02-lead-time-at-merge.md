# e96s02: Lead time and rework are recorded at merge from git and the PR

<!-- story: e96s02 -->

Today a row enters cycle-times.yaml only if an agent remembers to add it.

## Requirements

### ADDED

- Every merged story MUST get a row without a manual command: lead time (first commit to merge) and rework (pushes or commits after the first review or red check).
- A value that cannot be measured MUST be left empty with its reason, never estimated.
- Recording MUST NOT need a push to `main` that skips the required checks.

## Out of scope

- Dashboards (e49).

## Acceptance

```bash
bash scripts/test-record-at-merge.sh
```

## Verification Script

1. Merge a story and find its row with a measured lead time.
