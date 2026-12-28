# e56s01: A/B run records the go decision for the 29-skill cut

<!-- story: e56s01 -->

The cut was approved on condition that the A/B run came first (PR 287). Neither stop condition was met.

## Requirements

### ADDED

- A/B run records the go decision for the 29-skill cut.

Detail for each skill is in [CUT-LIST_LATEST.md](CUT-LIST_LATEST.md). A merge moves only what is unique and never pastes two bodies together.

## Acceptance

```bash
grep -q 'bp-subset' specs/benchmarks/reports/AB-*cut29.yaml
```

## Verification Script

1. Run the acceptance command and read its exit code.
