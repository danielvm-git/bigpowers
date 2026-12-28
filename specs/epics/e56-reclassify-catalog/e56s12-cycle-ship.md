# e56s12: Cycle and ship skills are merged and recipes updated

<!-- story: e56s12 -->

run-planning, compose-workflow, execute-plan, setup-environment, commit-message, smoke-test, publish-package, hook-commits.

## Requirements

### MODIFIED

**Before:** run-planning, compose-workflow, execute-plan, setup-environment, commit-message, smoke-test, publish-package, hook-commits.

**After:** Cycle and ship skills are merged and recipes updated. Old names still resolve through a stub (e53s02).

Detail for each skill is in [CUT-LIST_LATEST.md](CUT-LIST_LATEST.md). A merge moves only what is unique and never pastes two bodies together.

## Acceptance

```bash
bash scripts/generate-workflow-diagrams.sh && bash scripts/check-skill-size.sh && bash scripts/sync-skills.sh && bash scripts/validate-tombstones.sh && bash scripts/run-skill-verify.sh && bash scripts/golden-g13-script-orphans.sh && bash scripts/trace-stories.sh --strict && npm run compliance
```

## Verification Script

1. Run the acceptance command and read its exit code.
