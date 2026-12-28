# e56s10: Discovery and interview skills are merged

<!-- story: e56s10 -->

scope-work, audit-plan and find-way into elaborate-spec; grill-with-docs and model-domain into grill-me; design-interface into deepen-architecture.

## Requirements

### MODIFIED

**Before:** scope-work, audit-plan and find-way into elaborate-spec; grill-with-docs and model-domain into grill-me; design-interface into deepen-architecture.

**After:** Discovery and interview skills are merged. Old names still resolve through a stub (e53s02).

Detail for each skill is in [CUT-LIST_LATEST.md](CUT-LIST_LATEST.md). A merge moves only what is unique and never pastes two bodies together.

## Acceptance

```bash
node scripts/check-skill-links.js && bash tests/test-artifact-assertions.sh && bash scripts/sync-skills.sh && bash scripts/validate-tombstones.sh && bash scripts/run-skill-verify.sh && bash scripts/golden-g13-script-orphans.sh && bash scripts/trace-stories.sh --strict && npm run compliance
```

## Verification Script

1. Run the acceptance command and read its exit code.
