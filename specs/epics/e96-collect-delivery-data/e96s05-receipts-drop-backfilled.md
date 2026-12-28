# e96s05: Receipts leave out backfilled rows

<!-- story: e96s05 -->

The receipts page reads rows that the ledger itself marks as fabricated. The found_in field of BUG specs waits for the cut, because it lives in the bug skill.

## Requirements

### MODIFIED

- **Before:** all rows are aggregated. **After:** rows with `source: backfilled` or no source MUST be left out, and the count left out is shown.

## Out of scope

- `found_in` on BUG specs (after e56).
- Deleting old rows.

## Acceptance

```bash
bash scripts/test-build-receipts.sh
```

## Verification Script

1. Run `bash scripts/build-receipts.sh`; the metrics section reports how many rows it used.
