# e56s14: The finished catalog has a new baseline and the 9 kept skills without verify lines get one

<!-- story: e56s14 -->

New baseline, typed counts and docs fixed, freeze closed. Removing the stubs is a later breaking PR for 3.0.0. The A/B rerun is stream I.

## Requirements

### MODIFIED

**Before:** New baseline, typed counts and docs fixed, freeze closed. Removing the stubs is a later breaking PR for 3.0.0. The A/B rerun is stream I.

**After:** The finished catalog has a new baseline and the 9 kept skills without verify lines get one. Old names still resolve through a stub (e53s02).

Detail for each skill is in [CUT-LIST_LATEST.md](CUT-LIST_LATEST.md). A merge moves only what is unique and never pastes two bodies together.

## Acceptance

```bash
bash scripts/check-catalog-drift.sh && bash scripts/sync-skills.sh && bash scripts/validate-tombstones.sh && bash scripts/run-skill-verify.sh && bash scripts/golden-g13-script-orphans.sh && bash scripts/trace-stories.sh --strict && npm run compliance
```

## Verification Script

1. Run the acceptance command and read its exit code.
