# e95s02: CI fails when a new traceability blind spot appears

<!-- story: e95s02 -->

Closes BUG-2026-12-28-new-blind-spot-passes-ci. CI tests the scanner and never runs the scan.

## Requirements

### MODIFIED

- **Before:** a new HIGH finding passes CI. **After:** CI MUST run `scripts/check-blind-spots.sh` and fail on a HIGH finding that is not in the baseline.
- The scan MUST give the same result on a fresh clone as on the maintainer machine; if a check depends on the machine, it is reported and does not fail.

## Out of scope

- Shrinking the baseline of 281 stories.
- Failing on MEDIUM or LOW findings.

## Acceptance

```bash
grep -q check-blind-spots scripts/lib/golden-suite-gates.sh && bash scripts/check-blind-spots.sh
```

## Verification Script

1. Mark a story with no evidence as done on a branch; the CI gate fails and names it.
