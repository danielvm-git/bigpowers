# e56s02: Stubs can point at a skill, script, rule or nowhere and stop counting as skills

<!-- story: e56s02 -->

A stub lived until the next minor release, could only point at a skill, counted as a skill and dropped HTML story tags.

## Requirements

### MODIFIED

**Before:** A stub lived until the next minor release, could only point at a skill, counted as a skill and dropped HTML story tags.

**After:** Stubs can point at a skill, script, rule or nowhere and stop counting as skills. Old names still resolve through a stub (e53s02).

Detail for each skill is in [CUT-LIST_LATEST.md](CUT-LIST_LATEST.md). A merge moves only what is unique and never pastes two bodies together.

## Acceptance

```bash
bash scripts/test-tombstone-mechanism.sh && test ! -d skills/define-success && bash scripts/sync-skills.sh && bash scripts/validate-tombstones.sh && bash scripts/run-skill-verify.sh && bash scripts/golden-g13-script-orphans.sh && bash scripts/trace-stories.sh --strict && npm run compliance
```

## Verification Script

1. Run the acceptance command and read its exit code.
