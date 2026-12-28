# e56s08: bigpowers guard install sets up the git guard and guard-git is stubbed

<!-- story: e56s08 -->

Waits for stream A (e95 guards) on main. The skill is never removed before the command exists.

## Requirements

### MODIFIED

**Before:** Waits for stream A (e95 guards) on main. The skill is never removed before the command exists.

**After:** bigpowers guard install sets up the git guard and guard-git is stubbed. Old names still resolve through a stub (e53s02).

Detail for each skill is in [CUT-LIST_LATEST.md](CUT-LIST_LATEST.md). A merge moves only what is unique and never pastes two bodies together.

## Acceptance

```bash
node scripts/test-guard-git-normalize.js && node scripts/test-install-helpers.js && bash scripts/sync-skills.sh && bash scripts/validate-tombstones.sh && bash scripts/run-skill-verify.sh && bash scripts/golden-g13-script-orphans.sh && bash scripts/trace-stories.sh --strict && npm run compliance
```

## Verification Script

1. Run the acceptance command and read its exit code.
