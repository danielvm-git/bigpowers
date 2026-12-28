# e56s07: The traceability decision table is a tested program

<!-- story: e56s07 -->

gate-trace applied a decision table by hand.

## Requirements

### MODIFIED

**Before:** gate-trace applied a decision table by hand.

**After:** The traceability decision table is a tested program. Old names still resolve through a stub (e53s02).

Detail for each skill is in [CUT-LIST_LATEST.md](CUT-LIST_LATEST.md). A merge moves only what is unique and never pastes two bodies together.

## Acceptance

```bash
bash scripts/run-gate-trace-verify.sh --self-test && bash scripts/sync-skills.sh && bash scripts/validate-tombstones.sh && bash scripts/run-skill-verify.sh && bash scripts/golden-g13-script-orphans.sh && bash scripts/trace-stories.sh --strict && npm run compliance
```

## Verification Script

1. Run the acceptance command and read its exit code.
