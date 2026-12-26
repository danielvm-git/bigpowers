---
name: fix-bug
model: sonnet
metadata: {bigpowers-effort: standard}
description: Bug fix chain — investigate-bug, kickoff-branch, develop-tdd, validate-fix, release-branch. Use when user reports a defect.
---

# Fix Bug

**Boundary**: Bug fix chain — `investigate-bug` (entry point + RCA via `diagnose-root`) → `kickoff-branch` → `develop-tdd` → `validate-fix` → `release-branch`. Does not implement RCA or write bug files directly.

Run the skills in order. Each one produces the input the next one needs.

## Discovered gate failures

Valid entry **without a user-reported bug** when:

- **Preflight** or **CI** is red at kickoff or verify-work
- **Golden suite** or project baseline is red (`bash scripts/run-verification-gates.sh` or equivalent)
- A reproducible gate failure during unrelated epic work exceeds quick-fix guardrails

Create `specs/bugs/BUG-*.md` via `investigate-bug` describing the gate failure, then run the chain below.

## Chain

| Step | Skill / action |
|------|----------------|
| 1 | `investigate-bug` — history check, RCA (via `diagnose-root`), fix plan → `specs/bugs/BUG-*.md` |
| 2 | `kickoff-branch` — create the fix branch |
| 3 | `develop-tdd` — red-green against the bug file's verify steps |
| 4 | `validate-fix` — re-run failing test, full suite, typecheck, lint |
| 5 | `release-branch` — open the PR |

## Process

1. **Step 1 — investigate-bug:** If no `specs/bugs/BUG-*.md` exists, run `investigate-bug` first — it handles history check, RCA (via `diagnose-root`), fix approach, and writes the bug file.
2. **Step 2 — kickoff-branch:** Create the fix branch.
3. **Step 3 — develop-tdd:** `develop-tdd` against the bug file's verify steps.
4. **Step 4 — validate-fix:** `validate-fix` — re-run failing test, full suite, typecheck, lint.
5. **Step 5 — release-branch:** Open the PR via `release-branch`.

## Bug file SoT

One markdown file per bug with frontmatter:

```yaml
---
bug_id: BUG-001
status: open
severity: high
scope: api
title: Short title
---
```

## Verify

→ verify: `test -d specs/bugs && test -f scripts/run-skill-verify.sh`
