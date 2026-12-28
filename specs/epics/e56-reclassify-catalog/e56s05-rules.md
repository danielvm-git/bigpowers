# e56s05: Three rules live in the constitution, not in skills

<!-- story: e56s05 -->

enforce-first, terse-mode and wire-observability.

## Requirements

### MODIFIED

**Before:** enforce-first, terse-mode and wire-observability.

**After:** Three rules live in the constitution, not in skills. Old names still resolve through a stub (e53s02).

Detail for each skill is in [CUT-LIST_LATEST.md](CUT-LIST_LATEST.md). A merge moves only what is unique and never pastes two bodies together.

## Acceptance

```bash
grep -qi 'health check' constitution.md && bash scripts/sync-skills.sh && bash scripts/validate-tombstones.sh && bash scripts/run-skill-verify.sh && bash scripts/golden-g13-script-orphans.sh && bash scripts/trace-stories.sh --strict && npm run compliance
```

## Verification Script

1. Run the acceptance command and read its exit code.
