# e94s05: The doctrine says who merges what, and a golden gate keeps it true

<!-- story: e94s05 -->

The rule must be written where agents read it and checked where CI runs, or it will drift like the other P1 rules.

## Requirements

### MODIFIED: CONVENTIONS integrate line
**Before:** `Integrate: Use gh pr create + gh pr merge --squash via release-branch.`
**After:** the line names `scripts/merge-pr.sh`; a `[merge-by-risk]` P1 rule is added to the risk tiers; `skills/release-branch` step 6 uses the script and says what to do on exit 3.

### ADDED

- `docs/references/merge-by-risk.md` MUST describe the three tiers, how to tune `specs/risk-paths.yaml` from a replay, and the ruleset recommendation.
- A golden gate `merge-by-risk` MUST run the classifier, merge-pr and hook suites.

## Out of scope

- Creating a new skill (catalog freeze); every change is an edit to an existing skill, script or doc.

## Acceptance

```bash
grep -q 'merge-pr.sh' CONVENTIONS.md && grep -q 'merge-by-risk' scripts/lib/golden-suite-gates.sh && bash scripts/run-skill-verify.sh skills/release-branch && node scripts/test-package-contents.js && echo OK
```

## Verification Script

1. Read `skills/release-branch/SKILL.md` step 6; it shows `merge-pr.sh` and no raw `gh pr merge`.
2. Run `bash scripts/run-verification-gates.sh`; the `merge-by-risk` gate appears and passes.
