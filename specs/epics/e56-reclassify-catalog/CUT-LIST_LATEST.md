# e56 cut list: from 80 skills to 29

**Date:** 2026-12-22 · **Catalog read:** main at `f2bf3525` (v2.99.3) · **Status:** approved by the owner on 2026-12-22, on condition that the A/B run in section 4 comes first

Analysis only. No skill has changed. The names to keep are in [`proposed-skills.txt`](proposed-skills.txt).

## Summary

| Verdict | Skills |
|---|---|
| Keep | 29 |
| Merge into a kept skill | 33 |
| Move to script | 10 |
| Move rule to constitution | 3 |
| Delete | 5 |
| **Total** | **80** |

One of the 80, `define-success`, is already an expired stub, so 79 are live.

- Skill descriptions, which a host loads in every session, fall from 21,121 to 7,739 characters (63% less).
- Skill bodies fall from about 45,600 to 21,500 words, before the merges add some text back.
- TRUE-NORTH asks for 25 or fewer. This list stops at 29. Call 1 says how to reach 25.

## How the verdicts were made

TRUE-NORTH keeps a skill only if it (a) enforces something, (b) records intent the model cannot infer, or (c) shows a measured gain.

**No skill passes (c). There is no per-skill A/B evidence, for any of the 80.** So every verdict rests on (a), (b), overlap and use, after reading each body. What evidence exists is for the whole catalog:

| Run (all on cheap DeepSeek models) | Pass rate, vanilla / bigpowers | 95% CI of the difference | Cost | Input tokens |
|---|---|---|---|---|
| `AB-2026-11-02` (k=3, 8 tasks) | 0.88 / 0.96 | -0.08 to +0.25 | 1.9x | 2.5x |
| `AB-2026-11-02-deepseek…k10` (8 tasks) | 0.96 / 0.98 | -0.05 to +0.06 | 1.9x | 3.1x |
| `…k10-ablation` (3 tasks) | 0.90 / 0.90 | -0.17 to +0.13 | 1.7x | 3.1x |
| `…pi-docker-flash-k10-hard` (6 tasks) | 0.98 / 0.97 | -0.08 to +0.03 | 2.0x | 4.8x |

- No run shows a gain or a loss in pass rate. The cost is clear and repeated.
- The ablation had arms with 6 skills, no skills, or skills only. All cost less than the full set. None differed from vanilla beyond noise.
- `BENCHMARK-survey-context-2026-07-06.yaml` says "delta 1.0". It is not evidence: its grader greps this repo's own `state.yaml`, and no agent ran. The current runner reports such cases as unmeasured.
- `metrics.skill_timings` in `state.yaml` has 3 calls in total, so there is no usage data either.

Confidence is my confidence in the verdict, not a measurement.

## 1. All 80 skills

"Referenced by" counts live references in other skills, scripts and tests, CI workflows, `specs/workflows/` recipes, and doctrine files. Every skill is also listed by name in `model-profiles.md`, `skills-lock.json` and generated host copies, so those are left out. So are tables that list most skills: `generate-skill-index.sh`, `mcp-server.js`, `srp-engine.js`, `check-skill-size.sh`. No CI workflow names a skill directly.

| # | Skill | Purpose | Verdict | Reason | Referenced by | Confidence |
|---|---|---|---|---|---|---|
| 1 | `align-grid` | Swiss modular-grid web pages | delete | Off mission: SCOPE and VISION exclude domain scaffolds. No skill calls it. | nobody | medium |
| 2 | `assess-impact` | Blast radius of a change | keep | Records `IMPACT_LATEST.md`; build-epic gates on its score. | 4 skills; recipes: check-stack | medium |
| 3 | `audit-code` | Self-review checklist before commit | keep | `assert-epic-gate.sh` blocks a commit or release without its pass. | 17 skills; scripts: assert-epic-gate.sh, parallel-review-worktrees.sh, record-cycle-time.sh +4; recipes: code-review, security, ship; doctrine: CONVENTIONS | high |
| 4 | `audit-plan` | READY or NOT READY verdict on a foreign plan | merge into elaborate-spec | Same gap questions as elaborate-spec. No skill calls it. | nobody | medium |
| 5 | `build-epic` | Story cycle: plan, branch, TDD, verify, audit, ship | keep | Drives `epic_cycle` in `state.yaml`; calls the epic gate. | 13 skills; scripts: completeness-critic.sh, g12_status_check.py, generate-workflow-diagrams.sh +1 | high |
| 6 | `change-request` | Add a requirement or reorder epics | merge into plan-release | Edits the same `release-plan.yaml` with the same WSJF formula. | 2 skills: plan-release, run-planning; doctrine: CONVENTIONS | medium |
| 7 | `commit-message` | Draft a Conventional Commit | merge into release-branch | The model knows the format and the git hook enforces it. | 9 skills; scripts: validate-doctrine.sh; recipes: ship; doctrine: CONVENTIONS | medium |
| 8 | `compose-workflow` | Recipes that chain skills | merge into orchestrate-project | A second orchestrator; its recipes are already YAML data. | 1 skill: using-bigpowers | medium |
| 9 | `craft-skill` | Write a skill and pass its validators | keep | Ends in three deterministic validators. | 2 skills: evolve-skill, using-bigpowers; scripts: validate-agentic-ste.sh, validate-skill-catalog.sh; doctrine: CLAUDE, CONVENTIONS | high |
| 10 | `deepen-architecture` | Find shallow modules to deepen | keep | Updates ADRs and `import-boundaries.json`, which CI checks. | 5 skills | medium |
| 11 | `define-language` | Domain glossary | keep | Records intent the model cannot infer. | 4 skills; doctrine: constitution | medium |
| 12 | `define-success` | Tombstone of plan-work since v2.86 | delete | Already merged. `validate-tombstones.sh` reports EXPIRED. | scripts: generate-workflow-diagrams.sh; doctrine: constitution | high |
| 13 | `delegate-task` | One subagent, two-stage review | keep | Survivor of the delegation pair. | 3 skills: dispatch-agents, execute-plan, using-bigpowers; doctrine: constitution | medium |
| 14 | `deploy` | Build, deploy, wait, check | keep | e86s04 and e87s03 put the ask gate and rollback here. | 2 skills: smoke-test, validate-contracts | medium |
| 15 | `design-interface` | Design it twice with subagents | merge into deepen-architecture | deepen-architecture already ships `INTERFACE-DESIGN.md`, the same method. | 2 skills: orchestrate-project, using-bigpowers | high |
| 16 | `develop-tdd` | Red-green-refactor in two commits | keep | `verify-tdd-red-commit.sh` and the test-lock hook enforce it. | 21 skills; scripts: assert-epic-gate.sh, validate-doctrine.sh, validate-skill-description.sh; recipes: build-fix, tdd; doctrine: CLAUDE, CONVENTIONS | high |
| 17 | `diagnose-root` | Four-phase root cause analysis | merge into fix-bug | Step 2 of fix-bug, 161 words. | 5 skills; recipes: build-fix | high |
| 18 | `diagnose-stall` | Why did the agent run stop? | merge into delegate-task | The recovery branch of delegation. | 2 skills: compose-workflow, dispatch-agents | medium |
| 19 | `dispatch-agents` | Parallel subagents | merge into delegate-task | Same briefs and depth tiers; becomes `--parallel`. | 5 skills; doctrine: CLAUDE, constitution | high |
| 20 | `edit-document` | Tighten an existing document | merge into simple-english | 180 words of general editing advice. | 2 skills: using-bigpowers, write-document | medium |
| 21 | `elaborate-spec` | Idea to clear spec by dialogue | keep | Records `planning-context.yaml`: pure intent. | 9 skills; scripts: assert-planning-artifacts.sh, generate-epics-wiki.sh | high |
| 22 | `enforce-first` | F.I.R.S.T test rubric | move rule to constitution | The body already points at CONVENTIONS § Tests. | 5 skills; recipes: tdd | high |
| 23 | `evolve-skill` | Change a skill behind a benchmark | merge into craft-skill | Becomes `--evolve`; its gate has never produced a real delta. | 2 skills: run-benchmark, stocktake-skills | high |
| 24 | `execute-plan` | Run tasks one by one with checkpoints | merge into build-epic | build-epic resume mode already runs one step per call. | 8 skills | medium |
| 25 | `extract-design` | DESIGN.md from an HTML prototype | move to script | `extract.js` does the work. A domain tool. No skill calls it. | nobody | medium |
| 26 | `find-way` | Map a large effort as decision tickets | merge into elaborate-spec | A decision map is intent, so keep the format. Drop the issue tracker: the rules forbid issues from skills. | nobody | medium |
| 27 | `fix-bug` | Bug flow, from report to landed fix | keep | Bug files feed the registry; the test lock keys on `active_flow: fix_bug`. | 9 skills; scripts: init.js, test-agy-plugin-install.sh, test-install-helpers.js +1; doctrine: CLAUDE, CONVENTIONS | high |
| 28 | `gate-trace` | PASS or FAIL on traceability | move to script | A decision table is a program. Today the agent applies it by hand. | 2 skills: build-epic, release-branch; scripts: run-gate-trace-verify.sh | medium |
| 29 | `generate-allure-report` | Allure files from the YAML | move to script | The skill is one call to `generate-allure-report.sh`. | scripts: generate-allure-report.sh, test-package-contents.js, validate-skill-catalog.sh | high |
| 30 | `grill-me` | Question a plan until decisions are made | keep | Draws out decisions only the owner has. | 9 skills; scripts: validate-skill-catalog.sh; doctrine: constitution | medium |
| 31 | `grill-with-docs` | grill-me with cited docs | merge into grill-me | grill-me already has a docs mode. | 1 skill: grill-me; scripts: validate-skill-catalog.sh | high |
| 32 | `guard-git` | Block dangerous git commands | move to script | It is a hook. The skill is only its install guide. | 3 skills: audit-code, seed-conventions, using-bigpowers; scripts: check-import-boundaries.sh, git-argv.js, install-helpers.js +3; doctrine: CONVENTIONS | high |
| 33 | `harden-vps` | Harden a Linux server | delete | One vendor, one app. Off mission. No skill calls it. | nobody | high |
| 34 | `hook-commits` | Husky, lint-staged, Prettier | merge into wire-ci | The local half of the same gate setup. | 1 skill: using-bigpowers | medium |
| 35 | `inspect-quality` | Log bugs from a QA chat | merge into fix-bug | Same registry, without the fix; becomes `--log-only`. | 1 skill: using-bigpowers | medium |
| 36 | `investigate-bug` | Root cause and fix plan in a bug file | merge into fix-bug | Step 1 of fix-bug. | 8 skills; scripts: generate-context-bundle.sh; recipes: build-fix | high |
| 37 | `kickoff-branch` | Isolated branch on a green baseline | keep | Runs Preflight and takes the story lock. | 15 skills; scripts: git-argv.js, golden-g11-gitignore-venv.sh, omp-hooks.ts +2; doctrine: CLAUDE, CONVENTIONS, constitution | high |
| 38 | `maintain-wiki` | Refresh generated wiki pages | move to script | Three generator scripts plus grep one-liners. | 1 skill: build-epic | high |
| 39 | `map-codebase` | Write `tech-stack.md` from the code | merge into survey-context | Research found agent-written context files hurt slightly. Keep the file, not the skill. | 1 skill: survey-context | medium |
| 40 | `migrate-spec` | Convert GSD, spec-kit or BMAD specs | keep | Mapping tables the model cannot infer. First to leave for a pack. | 1 skill: audit-plan | low |
| 41 | `model-domain` | Question a plan against the glossary | merge into grill-me | Same interview; keep its ADR test and concurrency audit. | 6 skills; doctrine: constitution | medium |
| 42 | `orchestrate-project` | Six-phase project loop | keep | Holds `project_cycle`; gains the planning artifact check. | 6 skills; doctrine: CONVENTIONS, constitution | low |
| 43 | `organize-workspace` | Tidy logs, caches and drafts | delete | General knowledge. Writes no record and enforces nothing. | 1 skill: using-bigpowers | high |
| 44 | `plan-refactor` | Refactor plan in tiny commits | merge into plan-work | Same output shape: steps with verify commands. | 1 skill: using-bigpowers | medium |
| 45 | `plan-release` | Epics into `release-plan.yaml` | keep | Records order, WSJF and capsules. | 8 skills; scripts: assert-planning-artifacts.sh; doctrine: constitution | high |
| 46 | `plan-tests` | Risk-tiered test plan | merge into plan-work | plan-work already inherits its IDs and tiers. | doctrine: CONVENTIONS | medium |
| 47 | `plan-work` | Story spec and tasks with verify commands | keep | `plan-consistency-check.sh` blocks bad plans. | 27 skills; scripts: generate-epics-wiki.sh, plan-consistency-check.sh, srp-engine.test.js +5; recipes: plan; doctrine: CLAUDE, CONVENTIONS, constitution | high |
| 48 | `publish-package` | Publish to npm, crates, PyPI, Homebrew | merge into deploy | A registry is a deploy target. No skill calls it. | nobody | medium |
| 49 | `quick-fix` | Fast lane for data-only fixes | keep | Named in the fix-or-log rule; hard size limits. | 6 skills; doctrine: CLAUDE, CONVENTIONS | high |
| 50 | `release-branch` | Gates, PR or landing, cleanup | keep | Runs `merge-pr.sh`, `land-branch.sh` and the release gate. | 15 skills; scripts: git-argv.js, land-branch.sh, omp-hooks.ts +2; recipes: ship; doctrine: CONVENTIONS | high |
| 51 | `request-review` | Independent reviewers | keep | A fresh context is something the same agent cannot give itself. | 7 skills; recipes: code-review, security | medium |
| 52 | `research-first` | Prior art before building | keep | Records Prior Art in the scope file. | 5 skills; scripts: assert-planning-artifacts.sh; recipes: plan | low |
| 53 | `reset-baseline` | Stash or discard, then retest | delete | 114 words of git advice; the hook blocks the dangerous part. | nobody | high |
| 54 | `respond-review` | Work through review findings | merge into request-review | The second half of the same loop. | 4 skills; recipes: code-review | high |
| 55 | `run-benchmark` | Per-skill benchmark | move to script | The script runs no agent. The A/B runner replaces it. | 1 skill: evolve-skill; scripts: okf-benchmark.test.js | high |
| 56 | `run-evals` | Define evals before building | merge into plan-work | Code graders are verify commands already; keep the model rubric. | 6 skills; doctrine: constitution | low |
| 57 | `run-planning` | Advance the discover checklist | merge into orchestrate-project | Phases 1 to 3 of the same loop; keep `assert-planning-artifacts.sh`. | scripts: assert-planning-artifacts.sh | high |
| 58 | `scope-work` | In and out of scope file | merge into elaborate-spec | Same interview, second file. `SCOPE_LATEST.yaml` stays. | 8 skills; scripts: assert-planning-artifacts.sh, test-artifact-assertions.sh, validate-skill-description.sh | medium |
| 59 | `search-skills` | Find a skill by keyword | move to script | Hosts load every description; index and MCP search stay. | 2 skills: research-first, using-bigpowers; scripts: build-skill-index.sh | high |
| 60 | `security-review` | Security scan of a diff | keep | Its reports block verify-work and release-branch; has tested fixtures. | 3 skills: build-epic, validate-fix, verify-work; scripts: parallel-review-worktrees.sh, verify-cwe-fixture-sync.sh | high |
| 61 | `seed-conventions` | Set up AGENTS.md, CONVENTIONS.md, specs/ | keep | The interview records project intent. | 3 skills: audit-plan, extract-design, using-bigpowers; scripts: generate-context-bundle.sh, generate-workflow-diagrams.sh, verify-install.sh; doctrine: constitution | high |
| 62 | `session-state` | Record decisions and handoff | keep | Owns `state.yaml` rules, the resume contract. | 3 skills: commit-message, evolve-skill, seed-conventions; doctrine: CONVENTIONS | medium |
| 63 | `setup-environment` | Install dependencies | merge into kickoff-branch | A pre-step of the green baseline. Drop the dead `big-counter` text. | 3 skills: compose-workflow, reset-baseline, seed-conventions; scripts: golden-g11-gitignore-venv.sh, test-golden-g11-worktree-venv.sh; recipes: check-stack | high |
| 64 | `simple-english` | Rewrite docs in simple English | keep | Ships a lint script; survivor of the three document skills. | nobody | medium |
| 65 | `simulate-agents` | Mock user and auditor agents | merge into request-review | Two more reviewer roles for the same fan-out. | 1 skill: execute-plan | medium |
| 66 | `slice-tasks` | Scope into vertical stories | merge into plan-work | Three skills write `-tasks.yaml`; one is enough. | 8 skills; scripts: assert-planning-artifacts.sh, plan-consistency-check.sh, test-artifact-assertions.sh | high |
| 67 | `smoke-test` | HTTP checks after a deploy | merge into deploy | The last stage of deploy; `run-smoke.sh` stays. | 4 skills; scripts: run-smoke.sh; recipes: e2e | high |
| 68 | `spike-prototype` | Throw-away experiment, kept notes | keep | Records `SPIKE-*.md` learning; no other skill covers it. | 3 skills: elaborate-spec, grill-me, using-bigpowers | low |
| 69 | `stocktake-skills` | Audit the catalog | merge into craft-skill | Becomes `--audit`; the validators do the checking. | nobody | high |
| 70 | `survey-context` | Where am I, what is next | keep | Reads the cockpit; every session starts here. | 15 skills; scripts: assert-planning-artifacts.sh, bigpowers.js, install-helpers.js +3; recipes: check-stack, plan; doctrine: CLAUDE, CONVENTIONS, constitution | high |
| 71 | `terse-mode` | Short replies on request | move rule to constitution | One line in CONVENTIONS P3. Hosts have output styles. | 5 skills; doctrine: CLAUDE, CONVENTIONS, constitution | high |
| 72 | `trace-requirement` | Story to code matrix | move to script | `trace-stories.sh` writes the matrix; CI runs it. | scripts: sync-post.sh | high |
| 73 | `using-bigpowers` | First-run tour | merge into survey-context | One entry point. The tour text goes to the README. | 1 skill: search-skills; scripts: validate-skill-catalog.sh, verify-install.sh | medium |
| 74 | `validate-contracts` | Compare JSON key sets | move to script | The script supports one of its three modes; the rest is prose. | 1 skill: smoke-test; scripts: test-package-contents.js, validate-contracts.sh | high |
| 75 | `validate-fix` | Prove a fix | merge into fix-bug | Step 4 of fix-bug; keep the generalize sweep. | 7 skills; scripts: verify-generalize-sweep.sh; recipes: build-fix; doctrine: CONVENTIONS | high |
| 76 | `verify-work` | Acceptance gate with evidence | keep | Writes evidence; runs the critic and adversarial checks. | 18 skills; scripts: blind-spots.js, completeness-critic.sh, init.js +4; recipes: e2e; doctrine: CONVENTIONS, constitution | high |
| 77 | `visual-dashboard` | Browser view of the cockpit | move to script | A server, not a procedure. e49 makes it `bigpowers cockpit`. | 1 skill: using-bigpowers | medium |
| 78 | `wire-ci` | CI from bundled templates | keep | `wire-ci.sh` has exit codes; e87 adds PR jobs here. | 1 skill: audit-plan; scripts: init.js, test-install-helpers.js, test-package-contents.js +1 | high |
| 79 | `wire-observability` | JSON logs, health table, setup script | move rule to constitution | B1 already asks for structured logs; the rest is general knowledge. | 1 skill: using-bigpowers | medium |
| 80 | `write-document` | Write durable documents | merge into simple-english | General writing advice; keep the README template. | 1 skill: edit-document | medium |

**Check the counts.** This prints the totals and exits non-zero if a skill is missing, a merge target is not kept, or the name file disagrees:

```bash
python3 - <<'PY'
import collections, os, re
d = 'specs/epics/e56-reclassify-catalog/'
rows = re.findall(r'^\| \d+ \| `([a-z-]+)` \| [^|]+ \| ([^|]+) \|', open(d + 'CUT-LIST_LATEST.md').read(), re.M)
live = {s for s in os.listdir('skills') if os.path.isfile(f'skills/{s}/SKILL.md')}
keep = {n for n, v in rows if v == 'keep'}
targets = {v[11:] for n, v in rows if v.startswith('merge into ')}
print(dict(collections.Counter('merge' if v.startswith('merge') else v for n, v in rows)), 'total', len(rows))
assert len(rows) == 80 and {n for n, v in rows} == live and targets <= keep
assert keep == set(open(d + 'proposed-skills.txt').read().split()) and len(keep) == 29
PY
```

(Run it before the cut starts: it compares against the live 80.)

## 2. The resulting catalog

| Movement | Skills | Count |
|---|---|---|
| Meta | `orchestrate-project`, `build-epic`, `session-state`, `craft-skill`, `seed-conventions`, `migrate-spec` | 6 |
| Frame | `survey-context`, `research-first`, `spike-prototype` | 3 |
| Specify | `elaborate-spec`, `grill-me`, `define-language`, `deepen-architecture` | 4 |
| Plan | `plan-release`, `plan-work`, `assess-impact` | 3 |
| Build | `kickoff-branch`, `develop-tdd`, `delegate-task`, `quick-fix`, `wire-ci` | 5 |
| Prove | `verify-work`, `audit-code`, `request-review`, `security-review`, `fix-bug` | 5 |
| Ship and sustain | `release-branch`, `deploy`, `simple-english` | 3 |
| **Total** | | **29** |

What moves in:

| Kept skill | Absorbs |
|---|---|
| `fix-bug` | `investigate-bug`, `diagnose-root`, `validate-fix`, `inspect-quality` |
| `plan-work` | `slice-tasks`, `plan-refactor`, `plan-tests`, `run-evals` |
| `elaborate-spec` | `scope-work`, `audit-plan`, `find-way` |
| `grill-me` | `grill-with-docs`, `model-domain` |
| `survey-context` | `using-bigpowers`, `map-codebase` |
| `orchestrate-project` | `run-planning`, `compose-workflow` |
| `delegate-task` | `dispatch-agents`, `diagnose-stall` |
| `request-review` | `respond-review`, `simulate-agents` |
| `deploy` | `smoke-test`, `publish-package` |
| `craft-skill` | `evolve-skill`, `stocktake-skills` |
| `simple-english` | `write-document`, `edit-document` |
| `build-epic` | `execute-plan` |
| `kickoff-branch` | `setup-environment` |
| `plan-release` | `change-request` |
| `release-branch` | `commit-message` |
| `deepen-architecture` | `design-interface` |
| `wire-ci` | `hook-commits` |

A merge moves only what is unique, into the kept skill or its reference files. It must not paste two bodies together: the 120 and 150 line caps still apply.

## 3. Calls the owner must make

Each has a recommendation. Everything else in the table is routine.

| # | Question | Recommendation | What is lost |
|---|---|---|---|
| 1 | Stop at 29, or go to TRUE-NORTH's 25? | Stop at 29. Decide the last four after the A/B run and some real use: `orchestrate-project`, `research-first`, `spike-prototype`, `migrate-spec`. They record intent, but weakly. | At 29 the catalog misses the 25 target. At 25 it loses the project loop, prior-art notes, spike notes and importing foreign specs. |
| 2 | One `fix-bug`, or keep `investigate-bug` for people who only want a diagnosis? | One skill, with `--diagnose` (stop after the root cause) and `--log-only`. | A well-known name. 8 skills and the `/build-fix` recipe need new links. |
| 3 | Merge `commit-message` into `release-branch`? | Yes. Where the guard hook is installed it checks the format, and `land-branch.sh` and a test block AI footers. | A one-step command for a commit message. If you use it alone often, keep it and the total is 30. |
| 4 | `guard-git` is opt-in, and on most hosts the skill is the only way to install it. Is a script enough? | Yes, but only once a command such as `bigpowers guard install` exists. Never delete the skill first. | The agent-led setup per tool. If the command slips, new users get no guard. |
| 5 | Drop the domain skills (`align-grid`, `harden-vps`, and `extract-design` as a script only)? | Yes. SCOPE and VISION both exclude domain scaffolds. If you use one, move it to a separate pack, not back here. | A verified grid checker and a Linux hardening checklist. They stay in git history. |
| 6 | Fold the first-run tour and `map-codebase` into `survey-context`? | Yes. It stays the one place to start. | A separate welcome. A deep scan becomes a mode, so a brownfield user may miss it. |
| 7 | Merge `run-evals` into `plan-work`? | Yes. Keep its rubric and the three strictness tiers as a reference page. This is my least certain merge. | A named eval step, useful to people who build AI features. |
| 8 | Is `simple-english` the right survivor for documents? | Yes. It is the only one of the three with a lint script. | The BMAD writing method as a named skill. |
| 9 | Move `visual-dashboard` now or with e49? | With e49, in its first story. e49 has 58 mentions of that path. The skill count reaches 29 only then. | Up to one epic of waiting at 30. |
| 10 | How long do old names keep working? | Until 3.0.0, and at least 60 days. Ship the removal of stubs as the breaking change that makes 3.0.0. | Stubs stay in the catalog until then, so most of the token saving waits too, unless stubs are hidden from the model (story 2). |
| 11 | What A/B result stops the cut? | Stop if `bp-subset` passes at least 5 points less often than `bigpowers`, or does not use fewer input tokens. | A real loss under about 15 points can go unseen (section 4). |

## 4. Risks

I tested the cut in a scratch clone in two ways: (A) turn all 51 names into stubs with today's script, (B) delete the folders. Results are marked "seen".

### Old names

- **A stub lives for hours, not a release.** `validate-tombstones.sh` expires a stub when the minor version changes. The next `feat` merge takes 2.99.3 to 2.100.0. Seen: the one existing stub, `define-success`, is already expired.
- **A stub can point only at a skill.** `tombstone-skill.sh` refused `constitution.md` as a target (seen). 18 of the 51 names go to a script, a rule or nowhere.
- **Stubs still count as skills.** With 51 stubs the catalog still says 80 (seen), and hosts still load 51 descriptions.
- **Stubs drop story tags written as HTML comments.** 26 tags vanished, 22 of them found in no other source file (seen). `trace-stories.sh --strict` stayed green, so no gate would report it.
- **Removing a stub needs its row removed too.** Otherwise `validate-tombstones.sh` fails (seen).

### Gates and hard-coded names

| Where | What happens |
|---|---|
| `npm run compliance` | (A) Lost 8 steps and fell below the 94% gate (seen). Its step scripts read the text of `plan-tests` (5 of the 8), `run-evals`, `run-benchmark`, `execute-plan`, `validate-fix`, `terse-mode` and `visual-dashboard`. |
| `run-skill-verify.sh` | (A) Fails: 60 skips, ceiling 34. (B) `audit-code` and `deploy` fail: their checks look for `enforce-first` and `smoke-test` (seen). |
| `golden-g13-script-orphans.sh` | (A) Fails: `run-benchmark.sh` and `audit-catalog.sh` have no caller left (seen). This gate also counts mentions in `specs/epics/*.md`, so this file now hides the problem. |
| `validate-doctrine.sh` | (A) Fails: the `commit-message` stub has no handoff. (B) Fails on dead names in `model-profiles.md` (seen). |
| `test-install-helpers.js`, `verify-generalize-sweep.sh`, `run-gate-trace-verify.sh` | (B) Fail: they read files inside `guard-git`, `validate-fix` and `gate-trace` (seen). |
| `check-skill-links.js`, `test-package-contents.js` | (B) Fail: `deepen-architecture` links to `model-domain` formats, and generated copies stay behind (seen). |
| `assert-planning-artifacts.sh`, `verify-install.sh` | Use `scope-work`, `slice-tasks`, `run-planning` and `using-bigpowers` by name. |
| `specs/workflows/*.yaml` | 6 of 8 recipes name a cut skill: build-fix, tdd, ship, code-review, check-stack, e2e. |
| CONVENTIONS risk tiers | Name `validate-fix`, `commit-message`, `guard-git`, `plan-tests`, `change-request`, `terse-mode`. |
| Skill name tables | The same list is typed in `generate-skill-index.sh`, `mcp-server.js`, `srp-engine.js` and `check-skill-size.sh`. |
| The number 80 | Typed in `README.md`, `agent-tooling.md`, `catalog-freeze.md` and comments. `package.json` and the MCP header are stamped by sync. No gate requires exactly 80. |

### Other epics

| Epic | Effect | Action |
|---|---|---|
| e86 (in progress) | s03 edits `hook-commits`, which merges into `wire-ci`. s04 edits `deploy`, which stays. | Land e86 first, then story 12. |
| e87 | s01 and s02 edit `wire-ci`, s03 edits `deploy`. Both stay. | Build after e56, on the merged text. |
| e88 | Edits no skill. Its plan names `security-review`, which stays, and `investigate-bug`, which becomes `fix-bug`. | Update one name. |
| e91 | s03 and s04 migrate metadata for every skill, and already wait for e56. | 29 files instead of 80. |
| e49 | Built inside `skills/visual-dashboard`. | Call 9. Update its paths before it starts. |
| e85 (parked) | Adds a page to `plan-release`, which stays. | None. |

### The A/B test before shipping

The A/B harness on `main` has the arm. This run costs about $2.20 and 6 hours, by that branch's own past figures:

```bash
bash scripts/run-ab-eval.sh --arms vanilla,bigpowers,bp-subset \
  --skills-file specs/epics/e56-reclassify-catalog/proposed-skills.txt \
  --tasks ab-09,ab-11,ab-13,ab-17,ab-19,ab-20 --k 10 --out /tmp/bp-ab-cut
```

What it can and cannot show:

- **It can show cost, tokens and time.** That is the main thing the cut should improve.
- **It can catch only a large drop in pass rate.** With 60 runs per arm and vanilla near 98%, only a drop of about 15 points is likely to be seen.
- **It cannot judge most cut skills.** All tasks are small coding jobs. None uses deploy, review, discovery, bug logging or documents. A tie means "no harm on small coding tasks", nothing more.
- **It tests removal, not the merges.** Today's kept skills still name the cut ones. Run it again on the finished catalog.
- The eval's instruction file names six skills. All six are kept, so the test is fair on that point.
- Run records do not say which skills an agent opened. Mine the saved transcripts for that: it is the cheapest way to get the first usage data.

### Cost to the owner

Every file under `skills/**` is a high-risk path, so an agent cannot merge these PRs. Expect to merge about 14 PRs by hand.

## 5. Suggested stories

One PR each, in this order. Sizes use the simple 6-step BCP method and are my estimates, not calibrated. They total 67. Do not compare that with the 70 in VALUE-ENGINEERING: that is the 13D scale.

Every story that touches a skill also runs this common check, called **C** below:

```bash
bash scripts/sync-skills.sh && bash scripts/validate-tombstones.sh \
  && bash scripts/run-skill-verify.sh && bash scripts/golden-g13-script-orphans.sh \
  && bash scripts/trace-stories.sh --strict && npm run compliance
```

| # | Story | BCP | Verify |
|---|---|---|---|
| 1 | Run the A/B test above and record the go or stop decision (call 11). Needs the harness branch on main. | 3 | `ls specs/benchmarks/reports/AB-*cut*.yaml && grep -q 'bp-subset' specs/benchmarks/reports/AB-*cut*.yaml` |
| 2 | Make stubs fit for this cut: script, rule and "removed" targets, all story tags kept, longer life, hidden from the model where the host allows it, skips not counted. Remove `define-success`. | 8 | `bash scripts/test-tombstone-mechanism.sh && test ! -d skills/define-success` and C |
| 3 | One data file for skill names and phases, read by the four scripts that type the list today. | 5 | `node --check scripts/mcp-server.js && bash scripts/generate-skill-index.sh && git diff --exit-code SKILL-INDEX.md` |
| 4 | Delete `align-grid`, `harden-vps`, `organize-workspace`, `reset-baseline`. | 2 | `grep -q TOMBSTONE skills/harden-vps/SKILL.md` and C |
| 5 | Rules: `enforce-first`, `terse-mode`, `wire-observability` become lines in the constitution. | 3 | `grep -qi 'health check' constitution.md` and C |
| 6 | Tools with a script today: `trace-requirement`, `generate-allure-report`, `maintain-wiki`, `search-skills`, `validate-contracts`, `run-benchmark`, `extract-design`. Make the contract script fail on a type it cannot check; today it skips with exit 0. | 5 | `bash scripts/validate-contracts.sh --self-test` and C |
| 7 | `gate-trace`: write its decision table as a program with tests, then stub the skill. | 5 | `bash scripts/run-gate-trace-verify.sh --self-test` (must test verdicts, not the skill's text) and C |
| 8 | `guard-git`: add an opt-in install command and move the hook files, then stub the skill. | 5 | `node scripts/test-guard-git-normalize.js && node scripts/test-install-helpers.js` and C |
| 9 | Bugs: four skills into `fix-bug`. | 5 | `bash scripts/verify-generalize-sweep.sh --self-test` and C |
| 10 | Specs: `scope-work`, `audit-plan`, `find-way` into `elaborate-spec`; `grill-with-docs`, `model-domain` into `grill-me`; `design-interface` into `deepen-architecture`. Split in two if the diff is large. | 6 | `node scripts/check-skill-links.js && bash tests/test-artifact-assertions.sh` and C |
| 11 | Plans: four skills into `plan-work`; `change-request` into `plan-release`. Point `plan-tests.feature` at `plan-work`. | 6 | `bash scripts/audit-compliance.sh specs/verifications/features` and C |
| 12 | Cycle and ship: `run-planning`, `compose-workflow`, `execute-plan`, `setup-environment`, `commit-message`, `smoke-test`, `publish-package`, `hook-commits`. Update the recipes. Split into cycle and ship. | 6 | `bash scripts/generate-workflow-diagrams.sh && bash scripts/check-skill-size.sh` and C |
| 13 | The rest: `respond-review`, `simulate-agents`, `dispatch-agents`, `diagnose-stall`, `using-bigpowers`, `map-codebase`, `evolve-skill`, `stocktake-skills`, `write-document`, `edit-document`. Split by target. | 5 | `bash scripts/verify-install.sh` and C |
| 14 | Close: rerun the A/B test on the finished catalog, take a new baseline, end the freeze, fix the typed 80s and `docs/using-bigpowers.md`. Then, as a separate breaking PR for 3.0.0, remove the stubs. | 3 | `bash scripts/check-catalog-drift.sh` and, after the stubs go, `diff <(ls skills) specs/epics/e56-reclassify-catalog/proposed-skills.txt` |

`visual-dashboard` is not in a story: it moves in e49 (call 9).

If the answer to story 1 is "stop", stories 2, 4, 6 and 7 are still worth doing. They remove dead or duplicate text and do not depend on the result.
