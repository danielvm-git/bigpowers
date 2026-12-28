---
# story: e51s04
# story: e56s09
# story: e80s01
# story: e80s04
# story: e45s08
name: fix-bug
model: sonnet
metadata: {bigpowers-effort: standard}
description: "Bug flow, from report to landed fix: log, root cause, red-green, prove, release. Use when the user reports a defect or a QA session, when a gate is red, or to ask whether a fix holds. Flags: --diagnose stops after the root cause; --log-only records reports without fixing."
---

# Fix Bug

Runs the **fix_bug** flow without mixing epic build state.

| Mode | Does | Stops after |
|------|------|-------------|
| (default) | diagnose, fix, prove, land | step 4 |
| `--diagnose` | root cause and fix plan in the bug file | step 1 |
| `--log-only` | QA session: log each report, no fix — [REFERENCE-log.md](REFERENCE-log.md) | the registry |

> **HARD GATE** — Unless `--log-only`, set `specs/state.yaml` `active_flow: fix_bug` and `bug_cycle.current_step: 1` before starting.

## Discovered gate failures (e51s04)

Valid entry **without a user-reported bug** when Preflight or CI is red, the golden suite or baseline is red (`bash scripts/run-verification-gates.sh` or equivalent), or a reproducible failure during unrelated work exceeds the `quick-fix` guardrails.

## Four steps (`bug_cycle` in state.yaml)

| Step | What |
|------|------|
| 1 | Diagnose — write `specs/bugs/BUG-*.md` ([REFERENCE-diagnose.md](REFERENCE-diagnose.md)) |
| 2 | `develop-tdd` — red-green against the bug file's verify steps |
| 3 | Prove — [REFERENCE-prove.md](REFERENCE-prove.md) |
| 4 | `release-branch` — PR or solo landing |

Track `bug_cycle.current_step`, `bug_cycle.completed_steps` and `handoff.next_skill`; on resume, continue from the current step. Clear `bug_cycle` and `active_flow` after step 4.

### 1. Diagnose

1. Read `specs/bugs/registry.yaml` for prior bugs in the same scope or with similar symptoms.
2. If the problem is unclear, ask ONE question: "What's the problem you're seeing?" Then investigate.
3. State the security impact: `NONE / LOW / MEDIUM / HIGH / CRITICAL`.
4. Four phases, none skipped, recorded in the bug file: **Reproduce** (minimal steps, environment, logs) → **Isolate** (module or function; binary-search commits or config) → **Hypothesize** (ranked, each with a test that could disprove it) → **Verify** (confirm one root cause).

> **HARD GATE** — Do not propose a fix until Verify confirms one root cause with evidence. "It probably is X" is not verified.

5. Write the fix plan as RED-GREEN cycles and append the row to the registry.

### 3. Prove

> **HARD GATE** — "I think it works" is not evidence. Re-run the failing test, the full suite, typecheck and lint; add one hardening layer; sweep the whole defect class; then show the behavior itself.

→ verify: `test -d specs/bugs && bash scripts/verify-generalize-sweep.sh --self-test`
