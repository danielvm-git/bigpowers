# e56s06: Skills that wrap a script are replaced by the script

<!-- story: e56s06 -->

trace-requirement, generate-allure-report, maintain-wiki, search-skills, validate-contracts, run-benchmark, extract-design. The contract script must fail on a type it cannot check.

## Requirements

### MODIFIED

**Before:** trace-requirement, generate-allure-report, maintain-wiki, search-skills, validate-contracts, run-benchmark, extract-design. The contract script must fail on a type it cannot check.

**After:** Skills that wrap a script are replaced by the script. Old names still resolve through a stub (e53s02).

Detail for each skill is in [CUT-LIST_LATEST.md](CUT-LIST_LATEST.md). A merge moves only what is unique and never pastes two bodies together.

## Acceptance

```bash
bash scripts/validate-contracts.sh --self-test && bash scripts/sync-skills.sh && bash scripts/validate-tombstones.sh && bash scripts/run-skill-verify.sh && bash scripts/golden-g13-script-orphans.sh && bash scripts/trace-stories.sh --strict && npm run compliance
```

## Verification Script

1. Run the acceptance command and read its exit code.
