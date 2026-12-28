# e56s04: Off-mission skills are removed

<!-- story: e56s04 -->

align-grid, harden-vps, organize-workspace and reset-baseline.

## Requirements

### REMOVED

**Before:** align-grid, harden-vps, organize-workspace and reset-baseline.

**After:** (removed). Off mission per SCOPE and VISION; the text stays in git history.

Detail for each skill is in [CUT-LIST_LATEST.md](CUT-LIST_LATEST.md). A merge moves only what is unique and never pastes two bodies together.

## Acceptance

```bash
grep -q TOMBSTONE skills/harden-vps/SKILL.md && bash scripts/sync-skills.sh && bash scripts/validate-tombstones.sh && bash scripts/run-skill-verify.sh && bash scripts/golden-g13-script-orphans.sh && bash scripts/trace-stories.sh --strict && npm run compliance
```

## Verification Script

1. Run the acceptance command and read its exit code.
