---
name: audit-ux
model: sonnet
description: "Walks the screens a story built the way its users would and stress-tests them, every field, selection and path, empty and full lists (0, 3 and 300 records), wrong input, interruptions, server and network failures, other roles, record states, keyboard-only and phone use. The agent walks and judges each step as a defined persona, while scripts replay its recording with test values and injected faults. Starts from a budgeted plan the owner approves, then reports findings (P0 broken, P1 major or inconsistent, P2 polish) with evidence and a fix each, plus improvement proposals grounded in the walk, such as save-and-new for repeated entry. Applies the fixes the owner accepts and updates tests in the repo's own style. Use after develop-tdd on a story that changed screens or their behaviour, before audit-ui, or when the user asks for a UX review, a usability walkthrough, a stress test of a screen, or ideas to improve a flow."
---

<!-- freeze-exception: FORK-015, a fork-only lifecycle skill unrelated to the e54-e59 catalog migration -->

# Audit UX

develop-tdd proves the acceptance criteria. audit-ux walks the built screens as a user, beyond the criteria.
The agent judges each step. Scripts repeat the agent's recording and vary one thing at a time.

> **HARD GATE** — Run nothing before the owner approves the UX plan. The plan carries scope, persona, safety and budgets.
>
> **HARD GATE** — Run setup first. No `setup: done` marker in `ui-review.yaml` means stop and run [references/SETUP.md](../../../skills/audit-ux/references/SETUP.md).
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
| Config | `ux:` section of `specs/tech-architecture/ui-review.yaml`, from [templates/ui-review.yaml](../../../skills/audit-ux/templates/ui-review.yaml) |
| Personas | `specs/product/PERSONAS.yaml`, created by [references/SETUP.md](../../../skills/audit-ux/references/SETUP.md) |
| Decisions log | `specs/product/ux-decisions.md`, from [templates/ux-decisions.md](../../../skills/audit-ux/templates/ux-decisions.md) |
| Method and rules | [references/WALK-METHOD.md](../../../skills/audit-ux/references/WALK-METHOD.md), [references/UX-RULES.md](../../../skills/audit-ux/references/UX-RULES.md), [references/UX-PATTERNS.md](../../../skills/audit-ux/references/UX-PATTERNS.md); credits in [references/SOURCES.md](../../../skills/audit-ux/references/SOURCES.md) |
| Tools | `<skill-dir>/scripts/walk.mjs` (the agent's driver), `<skill-dir>/scripts/replay.mjs` (machine passes) |
| Plan and report | `specs/verifications/<story>-ux-plan.md`, `specs/verifications/<story>-ux-review.md`; verify-work reads the report's front block |
| Artifacts | `ux.artifacts_dir` (gitignored): recording, traces, screenshots, anomalies |
| Tasks | The story's `eNNsYY-tasks.yaml`: one `eNNsYYxN` task per accepted finding group or proposal |

`<skill-dir>` is this skill's directory. [REFERENCE.md](../../../skills/audit-ux/REFERENCE.md) holds the detail for every step.

## Process

> **Timing:** `bash scripts/bp-timing.sh start audit-ux` at invocation; `bash scripts/bp-timing.sh end audit-ux` before handoff.

### 0. Scope

1. Read `specs/state.yaml` for the active story, its spec and its `-tasks.yaml`.
2. List the changed screens and flows. Map each to a route.
3. Nothing a user does changed (copy or style only): write the report with `verdict: waived`, hand off to audit-ui.

### 1. Setup gate and readiness

1. Check the `setup` marker in `ui-review.yaml`. Missing or pending means stop and run [references/SETUP.md](../../../skills/audit-ux/references/SETUP.md). Do not draft personas or config here.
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

---

# Audit UX — Reference

<!-- FORK-015: detail for every step of SKILL.md. The method lives in references/WALK-METHOD.md. -->

## 1. Config

audit-ux shares `specs/tech-architecture/ui-review.yaml` with audit-ui. It reads `render` (address, start command, Docker runner, sign-in state) and owns the `ux:` section. The template is the universal [templates/ui-review.yaml](../../../skills/audit-ux/templates/ui-review.yaml): every key has a default, and `node <skill-dir>/scripts/discover-ui-review.mjs` drafts the repo-specific ones. Ask the owner only for the draft's `NEEDS OWNER` lines.

| Key | Meaning |
|---|---|
| `ux.personas` | Path of the personas file; default `specs/product/PERSONAS.yaml` |
| `ux.decisions` | Path of the decisions log; default `specs/product/ux-decisions.md` |
| `ux.glossary` | Glossary path; the `words` pass reads its terms and avoided synonyms |
| `ux.tenants` | `walk` and `machine`: two scratch tenants. Machine passes MUST NOT share the walk tenant |
| `ux.roles` | Role name to the command that writes that role's sign-in state; credentials come from environment variables only |
| `ux.entities` | Per list: `list` route, `seed`, `reset`, `count` commands, `states`, and the `sort` control |
| `ux.never` | Accessible names that scripts NEVER press: issue, send, pay, email |
| `ux.outbound` | Each outbound channel and the config key that names its target, e.g. `NAV_MODE` |
| `ux.log` | Command that prints the server log; `{since}` takes the run start time |
| `ux.siblings` | New route to an existing route of the same kind |
| `ux.fields` | Per field label: `class`, `fresh`, `reset`, `limit`, `expect` overrides |
| `ux.budget` | `agent_steps` (60), `machine_minutes` (30), `delta_steps` (20), `delta_minutes` (10) |
| `ux.api` | Path prefix of the app's own API calls; default `/api/` |
| `ux.artifacts_dir` | Gitignored folder for recordings, traces and screenshots |
| `setup` | The one-time repo setup marker (status, date, by). Setup writes `done`; audit-ux stops without it |
| `setup` | The one-time repo setup marker (status, date, by). Setup writes `done`; audit-ux stops without it |

Seed commands take `{n}`, `{values}` and `{status}`. An empty placeholder means "not given". `fixtures/app/ctl.mjs` shows the shape a repo seeder offers.

## 2. Setup gate

Repo setup is one-time work, separate from a story. [references/SETUP.md](../../../skills/audit-ux/references/SETUP.md)
holds the checklist: the discovered config, the personas, the sign-in commands,
the `ux:` specifics and the readiness proof. It ends by writing `setup: done`
into `ui-review.yaml`.

- Missing or pending marker: stop. Point the owner to SETUP.md. Do not draft personas or config here.
- Setup owns the first run. The plan gate in SKILL.md § 2 covers the story only.
- A missing seeder stays missing. Plan its passes as not covered. Offer the seeder as a separate story through change-request.

## 3. Readiness check

Run it before the plan reaches the owner:

1. `curl` the base address. Expect an answer below 500.
2. Run each role's sign-in command. Expect a storage state file.
3. Run `reset`, then `seed` with `n=3`, then `count`. Expect 3. Run `reset` again.
4. Start `walk.mjs serve`, send one `goto`, then `stop`. Expect one recorded step.

A failure stops the run. Report the failing command, its output and the remedy.

## 4. The plan file

Write `specs/verifications/<story>-ux-plan.md` from the template in WALK-METHOD § Plan template. Front block:

```yaml
story: eNNsYY
depth: full | delta | waived
persona: P1
budget: { agent_steps: 60, machine_minutes: 30 }
status: proposed | approved
```

The owner approves by reply. Set `status: approved` and record the date. Re-approval is needed only when scope or budget changes.

## 5. Driver

```bash
node <skill-dir>/scripts/walk.mjs serve --base <url> --out <dir> --storage <state.json> --locale hu &
node <skill-dir>/scripts/walk.mjs do --out <dir> '{"actions":[{"op":"mark","path":"H1"},{"op":"goto","url":"/clients"}]}'
node <skill-dir>/scripts/walk.mjs stop --out <dir>
```

| Op | Fields | Notes |
|---|---|---|
| `mark` | `path` | Starts a path label: `H` happy, `U` unhappy, `S` sibling, `O` outbound |
| `goto` | `url` | Relative to the base address |
| `click`, `check`, `uncheck` | `target` | |
| `fill` | `target`, `value` | The driver records the field's markup facts |
| `fillForm` | `fields: [{target, value}]` | One step for a whole form |
| `select` | `target`, `value` | By option label, then by value |
| `press` | `key`, optional `target` | |
| `back`, `reload`, `wait`, `viewport` | `ms`, `width`, `height` | |
| `shot`, `snapshot` | | A screenshot path; the full page outline |

Targets: `{"role":"button","name":"Save"}`, `{"label":"Name"}`, `{"text":"Save","exact":true}`, `{"testid":"..."}`, `{"placeholder":"..."}`, or `{"css":"..."}` as a last resort. Add `"dialog":"accept"` to an action to accept its confirm dialog. The driver dismisses dialogs by default and reports them.

The reply holds `ok`, `error`, `url`, `title`, the page outline as text (`snapshot`), page errors, console errors, dialogs and requests. Add `"shot":true` to a batch for a screenshot. Add `"full":true` for the whole outline.

- Read the outline by default. Take a screenshot when the state changes, or when the look matters.
- A failed action stops its batch. The driver records only actions that succeeded.
- Docker: run `serve` in the repo's Playwright image with `--host 0.0.0.0 --port 9333`. Publish the port to `127.0.0.1`. Call `do --connect 127.0.0.1:9333`.

## 6. Recording format

`<dir>/recording.jsonl` holds one JSON object per line. `mark` lines set the path label. Every action line carries `n`, `path`, the op and its fields. It also carries `at` (the URL afterwards), `requests` and `ms`. `fixtures/recording.sample.jsonl` is a real example.

## 7. Machine plan

Write `<artifacts>/machine-plan.json` from the approved plan and the config. Scripts read only this file.

```json
{ "base": "http://localhost:3000", "storage": "owner.json", "locale": "hu", "api": "/api/", "minutes": 15,
  "paths": ["H1"], "routes": ["/clients", "/clients/new"], "id_routes": ["/clients/{id}"], "never": ["Issue", "Send"],
  "passes": ["effort", "fuzz", "flow", "fault", "volume", "crawl", "role", "kbd", "mobile", "log", "odd", "state", "collate", "sibling", "slow", "words", "recipe"],
  "values_per_field": 12, "faults": ["500", "503", "timeout", "offline", "slow", "401", "403", "404", "409", "422", "429", "garbled"],
  "fields": { "Tax number": { "class": "tax_number", "fresh": "hu_tax", "reset": "clients" } },
  "entities": { "clients": { "list": "/clients", "seed": "npm run seed -- clients --count {n} --values {values} --status {status}", "reset": "npm run seed -- clients --reset", "sort": { "role": "button", "name": "Name" }, "states": ["draft", "issued"] } },
  "roles": { "reader": "reader.json" }, "siblings": { "H1": "S1" }, "edit_paths": [],
  "recipes": [{ "id": "R1", "code": "tax_number_taken", "path": "H1", "set": { "Tax number": "12345676-1-42" }, "repeat": 2, "reset": "clients" }],
  "glossary": [{ "term": "Client", "avoid": ["Customer"] }], "log": "docker logs --since {since} app", "slow": { "cpu": 4 } }
```

- `fresh` gives a unique field a new valid value per case: `hu_tax`, `email` or `suffix`.
- `reset` on a field empties that entity before each fuzz case of the field. Unique checks then never collide.
- `edit_paths` lists the paths that edit an existing record. Only they get the two-tab case.
- A pass whose input is missing reports `skipped` with the reason. It NEVER fails the run.

## 8. Running the passes

```bash
node <skill-dir>/scripts/replay.mjs --recording <dir>/recording.jsonl --plan <dir>/machine-plan.json --out <dir>/machine
```

Passes run in the order of `PASSES` in `scripts/lib/plan.mjs`. `log` brackets the run. At the minute cap, the remaining passes report `cut`.

Check in every 5 minutes while the run is live. Confirm three things: the process still runs, `coverage.json` grows pass by pass, and no pass reports `error` or a burst of `SCRIPT` anomalies. A run that looks broken stops at once. Re-plan it. Never wait for the cap to learn it was broken.

| Output | Content |
|---|---|
| `anomalies.json` | One entry per anomaly: `id`, `pass`, `rule`, the case, `evidence`, `trace` |
| `coverage.json` | Per pass: `ran`, `skipped`, `cut`, `error` or `note`, with reasons; the state matrix; the error-code reconciliation |
| `effort.json` | Actions, fields, keystrokes, page loads and requests per path |
| `traces/` | One Playwright trace per case that raised an anomaly; open with `npx playwright show-trace` |
| `shots/` | Volume, odd-data, state and collation screenshots for the agent's look |

## 9. Triage

Every anomaly gets one outcome, with its reason in the report:

| Outcome | When |
|---|---|
| Finding | It breaks the rule for this persona, and the evidence holds on a second look |
| Duplicate | Another finding has the same root cause; list it under that finding |
| Non-issue | The rule does not apply here, e.g. trimming spaces is the documented behaviour |

- `SCRIPT` anomalies mean a case stopped. Check the trace. Re-walk the step when the recording is stale.
- `NOTE` entries in `coverage.json` are hints for other skills, e.g. a submit without a session goes to security-review.

## 10. Report template

```markdown
---
story: eNNsYY
verdict: open | pass | waived
persona: P1
depth: full
rounds: 1
covered: []
# covered lists what a later delta run may trust: one entry per walked path,
# with the fields the machine passes checked. Example:
#   - path: H1
#     route: /clients/new
#     fields: [Name, Tax number, Email]
---
# UX review: <story title>

## Summary
<top five findings and top five proposals, one line each>

## Findings
| ID | P | Rule | Persona | Path/step | Evidence (trace, shot) | Fix | Status | Verdict |

## Proposals
| ID | Pattern | Evidence (effort counts) | Proposal | Impact | Effort | Verdict |

## Ideas without evidence

## Coverage
| Screen | Input | Order and interruption | Business errors | States | Roles | System failures |

## Error-code reconciliation
| Code | Reached | Shown | Finding |

## Not walked (why)
## Out of scope
## Test changes (file, change, finding)
## Rounds (round, new, fixed, open P0/P1/P2)
```

The `covered` block is the baseline for the next delta run. It replaces a separate baseline file:
the latest report with `verdict: pass` is the baseline. A delta run reads it, checks only what is
new or changed, and lists the rest under Not walked (why) as covered by that story. Artifacts stay
gitignored; a delta run re-walks the changed path and needs no old recording.

## 11. Verdicts, tasks and the decisions log

- Ask once for every verdict. Record each verdict with its reason.
- Group accepted findings and do-now proposals into `eNNsYYxN` tasks. Each task gets a `verify:` command and `status: failing`.
- Send backlog proposals to change-request, one per proposal.
- Append every proposal verdict to the decisions log. A pattern accepted in two stories goes to the owner as a house-rule candidate.

## 12. Fixes and tests

Fixes follow develop-tdd. One `eNNsYYxN` task per accepted group, with a `verify:` command and `status: failing`.
RED test commit first, prove RED with `bash scripts/verify-tdd-red-commit.sh`, then the GREEN fix commit.
Run `tests.preflight` from `ui-review.yaml` before close. A red preflight blocks the hand-off.

- Fix only what an accepted item names. Keep routes, field names, `data-testid` and legal copy unless the item names them.
- Find the nearest existing tests of the changed screen. Copy their runner, location, naming and assertion style.
- A behaviour fix gets a RED test first: the failing input, the fault, or the interruption from the anomaly.
- A failing fuzz value becomes a test case with that exact value.
- A test that fails outside the accepted items is a regression. Stop and report it.
- The recording of each happy path becomes verify-work's UAT script: one line per step, in the persona's words.

## 13. Re-check and close

Re-run by fix kind. The failed cases always re-run.

| Fix kind | Re-walk | Re-run |
|---|---|---|
| Structural: a new route, a modal becomes a page, steps added or removed, a field moves screens | The whole happy path; re-record the steps | flow, kbd, mobile, crawl, fuzz on the touched form, plus the failed passes |
| Behaviour: validation, an error message, a default, a value read-back | The touched steps only | The failed cases and the passes that cover that behaviour (fuzz, fault, role, state) |
| Look only: spacing, a label, a colour | None | The screenshot re-check; no machine passes |

- A structural fix changes navigation, focus, back and the URL. Passes that only check field values miss all of it.
- Re-record a step when its target changed.
- Round 3 without a close means stop and ask the owner.
- Close per SKILL.md § 8. Reset both tenants.

## 14. Self-tests

| Command | Proves | Time |
|---|---|---|
| `node <skill-dir>/scripts/check.mjs` | Test values, plan contract, recording format, pass registry, rule IDs | Under 1 s |
| `AUDIT_UX_PLAYWRIGHT=<dir> node <skill-dir>/scripts/replay.mjs --self-test --quick` | Every pass flags the bad test app and stays quiet on the good one | About 5 min |
| `... --self-test` | The same with every test value and every fault | About 15 min |
