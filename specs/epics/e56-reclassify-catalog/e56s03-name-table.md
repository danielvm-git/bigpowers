# e56s03: One data file holds skill names and phases

<!-- story: e56s03 -->

The same list was typed in four scripts.

## Requirements

### MODIFIED

**Before:** The same list was typed in four scripts.

**After:** One data file holds skill names and phases. Old names still resolve through a stub (e53s02).

Detail for each skill is in [CUT-LIST_LATEST.md](CUT-LIST_LATEST.md). A merge moves only what is unique and never pastes two bodies together.

## Acceptance

```bash
node --check scripts/mcp-server.js && bash scripts/generate-skill-index.sh && git diff --exit-code SKILL-INDEX.md && bash scripts/sync-skills.sh && bash scripts/validate-tombstones.sh && bash scripts/run-skill-verify.sh && bash scripts/golden-g13-script-orphans.sh && bash scripts/trace-stories.sh --strict && npm run compliance
```

## Verification Script

1. Run the acceptance command and read its exit code.
