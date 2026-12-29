---
name: audit-ux
model: sonnet
metadata: {bigpowers-effort: standard}
description: Walks the screens a story built the way its users would and stress-tests them, every field, selection and path, empty and full lists (0, 3 and 300 records), wrong input, interruptions, server and network failures, other roles, record states, keyboard-only and phone use. The agent walks and judges each step as a defined persona, while scripts replay its recording with test values and injected faults. Starts from a budgeted plan the owner approves, then reports findings (P0 broken, P1 major or inconsistent, P2 polish) with evidence and a fix each, plus improvement proposals grounded in the walk, such as save-and-new for repeated entry. Applies the fixes the owner accepts and updates tests in the repo's own style. Use after develop-tdd on a story that changed screens or their behaviour, before audit-ui, or when the user asks for a UX review, a usability walkthrough, a stress test of a screen, or ideas to improve a flow.
---
<!-- freeze-exception: FORK-015, a fork-only lifecycle skill unrelated to the e54-e59 catalog migration -->

# Audit UX

develop-tdd proves the acceptance criteria. audit-ux walks the built screens as a user, beyond the criteria.
The agent judges each step. Scripts repeat the agent's recording and vary one thing at a time.

> **HARD GATE** — Run nothing before the owner approves the UX plan. The plan carries scope, persona, safety and budgets.
>
> **HARD GATE** — Run setup first. No `setup: done` marker in `ui-review.yaml` means stop and run [references/SETUP.md](references/SETUP.md).
>
> **HARD GATE** — Scripts NEVER press an outbound or never-trigger control. The agent walks each outbound flow once, on test systems.
>
> **HARD GATE** — NEVER exceed a budget silently. At a cap, stop and ask the owner.
>
> **HARD GATE** — Every finding carries evidence: steps, persona, a trace or screenshot path, and a rule ID.
>
> **HARD GATE** — Change no product file before the owner gives verdicts on the report.
>
> **HARD GATE** — Do NOT hand off while a P0 is open or a P1 has no verdict. NEVER edit, skip or delete a test to make a change pass.

## Inputs and outputs

| Item | Where |
|---|---|
| Config | `ux:` section of `specs/tech-architecture/ui-review.yaml`, from [templates/ui-review.yaml](templates/ui-review.yaml) |
| Personas | `specs/product/PERSONAS.yaml`, created by [references/SETUP.md](references/SETUP.md) |
| Decisions log | `specs/product/ux-decisions.md`, from [templates/ux-decisions.md](templates/ux-decisions.md) |
| Method and rules | [references/WALK-METHOD.md](references/WALK-METHOD.md), [references/UX-RULES.md](references/UX-RULES.md), [references/UX-PATTERNS.md](references/UX-PATTERNS.md); credits in [references/SOURCES.md](references/SOURCES.md) |
| Tools | `<skill-dir>/scripts/walk.mjs` (the agent's driver), `<skill-dir>/scripts/replay.mjs` (machine passes) |
| Plan and report | `specs/verifications/<story>-ux-plan.md`, `specs/verifications/<story>-ux-review.md`; verify-work reads the report's front block |
| Artifacts | `ux.artifacts_dir` (gitignored): recording, traces, screenshots, anomalies |
| Tasks | The story's `eNNsYY-tasks.yaml`: one `eNNsYYxN` task per accepted finding group or proposal |

`<skill-dir>` is this skill's directory. [REFERENCE.md](REFERENCE.md) holds the detail for every step.

## Process

> **Timing:** `bash scripts/bp-timing.sh start audit-ux` at invocation; `bash scripts/bp-timing.sh end audit-ux` before handoff.

### 0. Scope

1. Read `specs/state.yaml` for the active story, its spec and its `-tasks.yaml`.
2. List the changed screens and flows. Map each to a route.
3. Nothing a user does changed (copy or style only): write the report with `verdict: waived`, hand off to audit-ui.

### 1. Setup gate and readiness

1. Check the `setup` marker in `ui-review.yaml`. Missing or pending means stop and run [references/SETUP.md](references/SETUP.md). Do not draft personas or config here.
2. Run the readiness check of REFERENCE § 3. A failure stops the run. Report it with its remedy.

### 2. Plan

1. Propose a depth: full, delta or waived (WALK-METHOD § Depth). Pick one primary persona.
2. List happy paths from the acceptance criteria and the persona's top tasks.
3. List unhappy samples from the three sources (WALK-METHOD § Unhappy paths).
4. List machine passes with case counts. A delta lists only new elements and open items on the screen. Mark each pass that lacks config as not covered.
5. Total both budgets. Over a cap, list ranked cuts.
6. Write the plan file. Present it. Wait for one approval.

### 3. Walk

1. Start `walk.mjs serve` on the walk tenant. Send actions with `walk.mjs do`, batched per form.
2. Answer the four walkthrough questions after each step. A "no" becomes a finding.
3. Walk each outbound flow once, for real, on test systems. Label it `O1` so scripts skip it.
4. Note proposal triggers at the step where they show.
5. A blocking P0 on the happy path stops the walk. Report it at once.

### 4. Machine passes

1. Write `machine-plan.json` from the approved plan (REFERENCE § 7).
2. Run `node <skill-dir>/scripts/replay.mjs` in the background on the machine tenant.
3. Check in every 5 minutes: process alive, `coverage.json` growing, no `error` pass, no burst of `SCRIPT` anomalies. A broken run stops at once and gets re-planned.
4. Walk the unhappy samples by hand while it runs.
5. Triage every anomaly into a finding, a duplicate or a non-issue. Record each reason.

### 5. Report

1. Write the report from REFERENCE § 10. Set `verdict: open`.
2. Merge findings by root cause. Set priorities from UX-RULES and the rubric.
3. Match proposal triggers against UX-PATTERNS. Read the decisions log first.
4. Fill the coverage record and the error-code reconciliation.

### 6. Owner verdicts

1. Present findings and proposals once. Ask for every verdict in one message.
2. Findings: accept, reject, later or dismiss. Proposals: do now, backlog, or reject.
3. Group accepted items into `eNNsYYxN` tasks with `verify:` commands and `status: failing`.
4. Send backlog proposals to change-request. Append every proposal verdict to the decisions log.

### 7. Fix, test, re-check

1. Fix per REFERENCE § 12. Write or update tests in the repo's own style.
2. Give each behaviour fix a RED test commit, prove RED with `verify-tdd-red-commit.sh`, then its GREEN fix commit.
3. Re-run by fix kind (REFERENCE § 13). A structural fix re-walks the whole happy path. It re-runs flow, kbd, mobile and crawl. A behaviour fix re-runs the failed cases and the passes it touches.
4. Flip each task to `passing` when its verify command exits 0. Run `tests.preflight`. Stop after round 3 and ask.

### 8. Close

1. Close when every item has a verdict and a status. No P0 is open. Every P1 has a verdict. Every audit-ux task passes.
2. Set `verdict: pass` in the report. Set `handoff.ux_review: closed` in `specs/state.yaml`.

## Priorities

| P | Means | Blocks |
|---|---|---|
| P0 | Broken: data lost, wrong or duplicated; a dead end; a false success; the task cannot finish; a WCAG A or AA failure in the flow | The hand-off |
| P1 | Major friction, or behaviour that differs from sibling screens or repo rules | The hand-off, until fixed or given a verdict |
| P2 | Polish | Never |
| Proposal | An improvement the walk evidence supports | Never |

## Red Flags

| Thought | Reality |
|---|---|
| "The machine passes are clean, so the flow is fine." | Scripts check facts. The walkthrough questions judge the flow. Run both. |
| "I will walk a few more steps past the budget." | Stop at the cap. Report what is left and ask. |
| "This proposal is obviously good." | Without walk evidence it goes under ideas, unranked. |
| "Seeding 300 records in the dev database is quicker." | Use the scratch tenants only. Reset them after the run. |
| "Setup is missing; draft it in the plan." | Run SETUP.md. The plan gate covers the story, not repo setup. |

## Handoff

Gate: CLOSED (or WAIVED) -> next: audit-ui
Writes: state.yaml handoff.next_skill = audit-ui; handoff.ux_review = closed | waived

## Verify

→ verify: `node skills/audit-ux/scripts/check.mjs && node skills/audit-ux/scripts/discover-ui-review.mjs --self-test && grep -q 'walk.mjs' skills/audit-ux/SKILL.md && echo OK`
