# e56s13: Review, delegation, survey, craft and document skills are merged

<!-- story: e56s13 -->

respond-review, simulate-agents, dispatch-agents, diagnose-stall, using-bigpowers, map-codebase, evolve-skill, stocktake-skills, write-document, edit-document.

## Requirements

### MODIFIED

**Before:** respond-review, simulate-agents, dispatch-agents, diagnose-stall, using-bigpowers, map-codebase, evolve-skill, stocktake-skills, write-document, edit-document.

**After:** Review, delegation, survey, craft and document skills are merged. Old names still resolve through a stub (e53s02).

Detail for each skill is in [CUT-LIST_LATEST.md](CUT-LIST_LATEST.md). A merge moves only what is unique and never pastes two bodies together.

## Acceptance

```bash
bash scripts/verify-install.sh && bash scripts/sync-skills.sh && bash scripts/validate-tombstones.sh && bash scripts/run-skill-verify.sh && bash scripts/golden-g13-script-orphans.sh && bash scripts/trace-stories.sh --strict && npm run compliance
```

## Verification Script

1. Run the acceptance command and read its exit code.
