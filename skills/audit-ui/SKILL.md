---
name: audit-ui
model: sonnet
metadata: {bigpowers-effort: standard}
description: Reviews the UI a story built, new pages and edited screens, by rendering them and checking them against the repo design library, the house style of sibling pages when no library exists, and universal layout and accessibility rules (nothing covered, clipped or overflowing, even spacing, contrast, focus, tap targets), plus marketing rules on marketing pages. Combines code checks on the diff, rendered measurements and a fresh-context screenshot review into a prioritized report (P0 broken, P1 inconsistent, P2 polish) with a fix per finding, then applies the fixes the owner approves and updates the story's tests in the repo's own style. Use after audit-ux (or after develop-tdd when no user-facing behaviour changed) on a story that changed UI, before verify-work, or when the user asks for a UI, design, layout or visual review.
---
<!-- freeze-exception: FORK-014, a fork-only lifecycle skill unrelated to the e54-e59 catalog migration -->

# Audit UI

develop-tdd delivers working behaviour, and audit-ux walks it. audit-ui looks at what that behaviour renders.
UI iteration starts from seeing the built screen, so this step runs after the build and before verify-work.

> **HARD GATE** — Render the changed screens before any verdict. No running app means stop and ask the owner.
>
> **HARD GATE** — Change no product file before the owner gives verdicts on the report.
>
> **HARD GATE** — Do NOT hand off to verify-work while a P0 finding is open.
>
> **HARD GATE** — Every finding carries evidence: a measurement, a screenshot path or a `file:line`.
>
> **HARD GATE** — Never edit, skip or delete a test to make a change pass. Update only tests an accepted finding names.

## Inputs and outputs

| Item | Where |
|---|---|
| Config | `specs/tech-architecture/ui-review.yaml`, from [templates/ui-review.yaml](templates/ui-review.yaml) |
| Rules | [references/RULES-UNIVERSAL.md](references/RULES-UNIVERSAL.md), [references/RULES-MARKETING.md](references/RULES-MARKETING.md); provenance in [references/SOURCES.md](references/SOURCES.md) |
| Tools | `<skill-dir>/scripts/scan-diff.sh` (code checks), `<skill-dir>/scripts/probe-ui.mjs` (rendered checks) |
| Report | `specs/verifications/<story>-ui-review.md`; its front block is what verify-work reads |
| Artifacts | `render.artifacts_dir` (gitignored): screenshots and `probe.json` per round |
| Tasks | The story's `eNNsYY-tasks.yaml`: one `eNNsYYuN` task per accepted finding group |

`<skill-dir>` is this skill's directory. [REFERENCE.md](REFERENCE.md) holds the detail for every step.

## Process

> **Timing:** `bash scripts/bp-timing.sh start audit-ui` at invocation; `bash scripts/bp-timing.sh end audit-ui` before handoff.

### 0. Scope

1. Read `specs/state.yaml` for the active story. Read its spec and its `-tasks.yaml`.
2. List the files changed since `code_checks.base_ref`. Keep the paths that match `ui_paths`.
3. No UI path changed: write the report with `verdict: waived`, set `handoff.ui_review: waived`, hand off to verify-work.

### 1. Sources and Design Read

1. When the config is missing, run `discover-ui-review.mjs` and merge its draft. Ask the owner only for the `NEEDS OWNER` lines. Show its `render` block.
2. Load the design sources in the order of REFERENCE § 2. Read long documents by heading only.
3. Write one Design Read per changed surface. Apply only the rule groups its profile enables.
4. Map the changed files to routes per REFERENCE § 3. Record the route set in the report.

### 2. Code checks

1. Run `bash <skill-dir>/scripts/scan-diff.sh` with the config's base, include, exclude and rules file.
2. Read each changed component against the library: one-off components, raw spacing, missing states.
3. Confirm every candidate in context. Drop a false candidate with its recorded reason.

### 3. Rendered checks

1. Confirm the app answers at `render.base_url`. Otherwise stop and ask the owner to start it.
2. Run `node <skill-dir>/scripts/probe-ui.mjs` on the route set with the config's widths and themes.
3. Add `--text-spacing` and `--forced-colors` on every run.
4. Add `--sample <sibling routes>` when no library covers the changed components.
5. Keep round 1's `probe.json`. Its inventory is the protected baseline for every later round.

### 4. Screenshot review

1. Hand the screenshots to a fresh-context reviewer with the brief in REFERENCE § 6.
2. Compare each changed screen with the story's mockup when one exists.
3. With no subagent available, review in-thread after a cold re-read. Record `in-thread`.

### 5. Report

1. Write the report from the template in REFERENCE § 7. Set `verdict: open`.
2. Merge duplicates into one finding per root cause. List every location under it.
3. Assign each priority from the rule files and from `priority_overrides`.
4. Write a concrete fix per finding. Name the library component or the token to use.

### 6. Owner verdicts

1. Present the findings table once. Ask for every verdict in one message.
2. Record each verdict as accept, reject, later or dismiss, with its reason.
3. Group accepted findings into `eNNsYYuN` tasks with `verify:` commands and `status: failing`.

### 7. Fix and test

1. Fix in `preserve` mode, levers in the order of REFERENCE § 9, with library components and tokens.
2. Write or update tests in the repo's own style, per REFERENCE § 10.
3. Give each behaviour fix a RED test commit before its GREEN fix commit.
4. Treat a test failing outside the accepted findings as a regression. Stop and report it.

### 8. Look again

1. Re-probe with `--compare <round-1 probe.json>`. Fix every U-KEEP finding.
2. Review the changed screens again. Run the story's `verify:` commands and the repo's test tier.
3. Flip each task to `passing` when its verify command exits 0.
4. Stop after round 3 and ask the owner how to proceed.

### 9. Close

1. Close when every finding has a verdict and a status, no P0 is open, and every audit-ui task passes.
2. Set `verdict: pass` in the report. Set `handoff.ui_review: closed` in `specs/state.yaml`.

## Priorities

| P | Means | Blocks |
|---|---|---|
| P0 | Broken: a user cannot see, reach, read or operate something; a WCAG AA failure; a page error; lost wiring | The hand-off to verify-work |
| P1 | Inconsistent: the change breaks the design library or the house style | Until the owner gives a verdict |
| P2 | Polish | Never |

## Red Flags

| Thought | Reality |
|---|---|
| "It looks right at my width." | Phones and wide screens break first. Render every configured width. |
| "The probe is clean, so the screen is fine." | The probe measures. The screenshot review judges hierarchy, states and consistency. Run both. |
| "This test pins the old look; delete it." | Update it in the fix commit and cite the finding ID. |
| "The P0 is small; fix it in the next story." | An open P0 blocks the hand-off. Fix it or dismiss it with evidence. |
| "The mockup is outdated, so ignore it." | Ask the owner. Record the reason in the report. |

## Handoff

Gate: CLOSED (or WAIVED) -> next: verify-work
Writes: state.yaml handoff.next_skill = verify-work; handoff.ui_review = closed | waived

## Verify

→ verify: `bash skills/audit-ui/scripts/scan-diff.sh --self-test && node skills/audit-ui/scripts/discover-ui-review.mjs --self-test && grep -q 'probe-ui.mjs' skills/audit-ui/SKILL.md && echo OK`
