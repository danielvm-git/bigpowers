# e56s09: Four bug skills are one fix-bug

<!-- story: e56s09 -->

investigate-bug, diagnose-root, validate-fix and inspect-quality, with --diagnose and --log-only.

## Requirements

### MODIFIED

**Before:** investigate-bug, diagnose-root, validate-fix and inspect-quality, with --diagnose and --log-only.

**After:** Four bug skills are one fix-bug. Old names still resolve through a stub (e53s02).

Detail for each skill is in [CUT-LIST_LATEST.md](CUT-LIST_LATEST.md). A merge moves only what is unique and never pastes two bodies together.

## Acceptance

```bash
bash scripts/verify-generalize-sweep.sh --self-test && bash scripts/sync-skills.sh && bash scripts/validate-tombstones.sh && bash scripts/run-skill-verify.sh && bash scripts/golden-g13-script-orphans.sh && bash scripts/trace-stories.sh --strict && npm run compliance
```

## Verification Script

1. Run the acceptance command and read its exit code.
