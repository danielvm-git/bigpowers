# e56s11: Planning skills are merged into plan-work and plan-release

<!-- story: e56s11 -->

slice-tasks, plan-refactor, plan-tests and run-evals into plan-work; change-request into plan-release.

## Requirements

### MODIFIED

**Before:** slice-tasks, plan-refactor, plan-tests and run-evals into plan-work; change-request into plan-release.

**After:** Planning skills are merged into plan-work and plan-release. Old names still resolve through a stub (e53s02).

Detail for each skill is in [CUT-LIST_LATEST.md](CUT-LIST_LATEST.md). A merge moves only what is unique and never pastes two bodies together.

## Acceptance

```bash
bash scripts/audit-compliance.sh specs/verifications/features && bash scripts/sync-skills.sh && bash scripts/validate-tombstones.sh && bash scripts/run-skill-verify.sh && bash scripts/golden-g13-script-orphans.sh && bash scripts/trace-stories.sh --strict && npm run compliance
```

## Verification Script

1. Run the acceptance command and read its exit code.
