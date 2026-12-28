# Project Setup Checklist (pre-implementation audit)

Paste the **Prompt** section into Claude Code inside any bigpowers project. It audits
the repo read-only and reports PASS / FAIL / N-A per item, with the skill to run for each FAIL.

## Recommended skill sequence (greenfield)

| # | Phase | Skill | Output that proves it ran |
|---|-------|-------|---------------------------|
| 0 | Bootstrap | `survey-context --tour` | Skills installed (`bigpowers setup`) |
| 1 | Initiate | `seed-conventions` | `CLAUDE.md`/`AGENTS.md`, `CONVENTIONS.md`, `specs/` tree |
| 2 | Initiate | `kickoff-branch` | Deps installed, clean baseline |
| 3 | Initiate | `guard-git` + `wire-ci` (adopt the portfolio template pair, see section G) | Protected `main`, pre-commit hooks, CI + deploy workflows |
| 4 | Discover | `survey-context` | `specs/state.yaml` handoff set |
| 5 | Discover | `research-first` (then `elaborate-spec`) | Prior art, rough idea turned into a spec |
| 6 | Design | `grill-me`, `grill-me --domain`, `define-language` | `UBIQUITOUS_LANGUAGE_LATEST.md`, `specs/adr/*`, `tech-stack.md` |
| 7 | Design | `survey-context --map` (brownfield only), `deepen-architecture` | `tech-stack.md` filled |
| 8 | Plan | `elaborate-spec` (spine 1/3) | `specs/product/SCOPE_LATEST.yaml`, `VISION_LATEST.yaml` |
| 9 | Plan | `plan-work` (spine 2/3) | Stories in `specs/epics/eNN-*/` |
| 10 | Plan | `plan-release` | `specs/release-plan.yaml` (WSJF order) |
| 11 | Plan | `plan-work` (spine 3/3) | `-tasks.yaml` with `verify:` per task, story tags |
| 12 | Plan | `plan-work --tests` + `security-review` (threat model) | `eNN-TEST_PLAN_LATEST.md`, `SECURITY_PLAN_LATEST.md` |
| 13 | Plan | `assess-impact` (non-trivial changes) | `specs/IMPACT_LATEST.md` |
| 14 | Gate | `orchestrate-project` (standard mode) | `project_cycle` in `state.yaml`, gates green |
| 15 | Build | `kickoff-branch` then `build-epic` (`develop-tdd` inside) | Worktree, clean baseline, red test first |

Optional: `constitution.md B1`, `visual-dashboard`, `orchestrate-project` (solo-git profile).

Why this order: conventions and guard rails come before any spec (so every later artifact
is checked); the planning spine is strictly scope, slice, plan; tests and threat model
are designed before code; branch isolation is last, immediately before TDD.

## Prompt

```text
Audit this repository for bigpowers pre-implementation readiness. READ-ONLY: do not edit,
create, or delete anything. Use rtk-prefixed commands where available. For each item output
PASS, FAIL, or N/A with one line of evidence (path, command output, or value). Do not
dismiss any red gate as pre-existing. End with a table of FAILs, each mapped to the skill
that fixes it, in the order they should be run.

A. Conventions and agent wiring (seed-conventions)
 1. CLAUDE.md or AGENTS.md exists; if both, CLAUDE.md is a symlink/copy of AGENTS.md.
 2. CONVENTIONS.md exists and has: Commands table (run, test, build, lint, Preflight),
    never-do list, defensive-code categories.
 3. CLAUDE.md/AGENTS.md has "Session Start" reading CLAUDE.md, CONVENTIONS.md,
    specs/state.yaml, specs/release-plan.yaml, and an Agent Rules section.
 4. If scripts/validate-agentic-ste.sh exists: run it with --strict on CLAUDE.md and CONVENTIONS.md.
 5. Stack profile merged (profiles/<name>.md) or explicitly "none".

B. specs/ cockpit
 6. Directories exist: specs/product, specs/epics, specs/epics/archive, specs/tech-architecture,
    specs/adr, specs/verifications, specs/bugs.
 7. Files exist and are non-empty (not just touched): specs/state.yaml, specs/release-plan.yaml,
    specs/execution-status.yaml, specs/product/SCOPE_LATEST.yaml, VISION_LATEST.yaml,
    specs/tech-architecture/tech-stack.md.
 8. All specs YAML parses (bash scripts/validate-specs-yaml.sh if present, else a YAML parser).
 9. state.yaml has handoff.next_skill, active_epic, bigpowers_version; no stale
    state.yaml.lock.

C. Environment and guard rails
10. Dependencies installed; Test command runs and baseline is green (or "no tests yet" is recorded).
11. Preflight command defined in CONVENTIONS.md runs green.
12. Pre-commit hooks installed (Husky/lint-staged or equivalent) and a conventional-commit check exists.
13. main is protected / direct push blocked (guard-git); check hook or branch protection.
14. CI workflow exists for the detected forge and runs Preflight (wire-ci). Details in section G.
15. .gitignore covers env files, secrets, build output, venvs.
16. Integrate mode chosen: team-pr (gh pr) or solo-git (specs/WORKFLOW-solo-git.md).

D. Discovery and design
17. Vision and scope are filled (problem, users, in/out of scope, success criteria).
18. Ubiquitous language: specs/UBIQUITOUS_LANGUAGE_LATEST.md or GLOSSARY_LATEST.yaml non-empty.
19. tech-stack.md names stack, modules, domain language, error-handling and API-shape decisions.
20. At least one ADR in specs/adr/ for each major decision (stack, data store, auth, hosting).
21. Plan stress-tested (grill-me / grill-with-docs evidence in state.yaml decisions or an ADR).

E. Planning spine
22. scope-work output precedes slice-tasks output (SCOPE_LATEST.yaml older than first epic).
23. Each epic capsule has epic.yaml plus story .md in countable-story-format.
24. release-plan.yaml lists every epic with WSJF order and baseline.
25. Every story has a -tasks.yaml; every task has a runnable verify: command.
26. Stories carry "# story: eNNsNN" tags; if scripts/trace-stories.sh exists, run it with --strict.
27. Per-epic test plan exists (specs/tech-architecture/eNN-TEST_PLAN_LATEST.md) with risk-scaled levels.
28. SECURITY_PLAN_LATEST.md exists with a threat model.
29. Impact assessment exists for any change touching shared modules.

F. Orchestration readiness
30. state.yaml project_cycle shows phases 1-3 (discover, elaborate, plan) completed and
    current_phase = 4 (build) or the active phase is explicit.
31. execution-status.yaml has every story pending (nothing started out of WSJF order).
32. No story in build state without a branch/worktree (kickoff-branch) and a clean baseline.
33. First story's first task begins with a failing test (RED) before implementation.

G. CI/CD best practices (source: danielvm-git/.github discussion #32, "Portfolio CI/CD Architecture")
   Applies when the repo is hosted on GitHub. Mark N/A with a reason if the project has no
   deployable artifact (CD items only) or is not on GitHub. Evidence = file path + line.
CI1. Template adoption: .github/workflows/ holds a local copy of the stack-matching template
     pair (test-build-release.yml + deploy.yml). It does NOT call another repo with
     "uses: danielvm-git/.github/...@" for the pipeline itself.
CI2. Stack match: template matches the stack (static, node, python, go, monorepo, fullstack,
     php, swift, pages). Swift has CI only (standalone, no deploy.yml).
CI3. Drift: workflow version/header matches the current workflow-templates/ in
     danielvm-git/.github (run scripts/audit-template-versions.sh there, or diff manually);
     report any mismatch with workflow-templates/CHANGELOG.md.
CI4. Decoupled stages: CI triggers on pull_request and push to main. deploy.yml triggers ONLY
     via workflow_run on the CI workflow name ("Test Build Release"), main only, and only
     when the CI conclusion is success.
CI5. CI contents, in order: preflight + Conventional Commits check; lint; typecheck; test;
     build; release (main only). Each stage that the stack supports is present.
CI6. Release engine: release job uses big-release (with git author/committer identity and
     root VERSION sync) or semantic-release (release_tool input), runs on main only, and has
     contents: write. Version-bump pushes use [skip ci].
CI7. Single build: build happens once in CI. deploy.yml contains no build/compile step; it
     deploys the exact SHA from the artifact.
CI8. Boundary artifact: CI uploads deploy-meta.json (sha, ref, app_type) with 3-day retention;
     deploy.yml downloads and validates it before deploying.
CI9. Concurrency: CI has cancel-in-progress: true; deploy.yml has cancel-in-progress: false.
CI10. Deploy action: deploy uses actions/bigbase-deploy@v1 (or a documented equivalent for the
      target), pinned to a version, not a branch.
CI11. Post-deploy verification: health check against site_url with a retry loop; site_url is
      set (not the "https://CHANGE-ME.bigbase.click" placeholder).
CI12. Inputs set deliberately: site_url, release_tool, node_version (or language version),
      type_checker (Python), node_subdir (monorepo).
CI13. Least privilege: top-level permissions are minimal; write scopes are granted per job
      (contents: write only on release). Third-party actions are pinned to a version or SHA.
CI14. Secrets: none in workflow files or repo; deploy secrets come from repo/org secrets or
      environments; production environment protection is configured if deploys are prod.
CI15. Local parity: the commands CI runs equal the Preflight in CONVENTIONS.md, so local
      green means CI green.
CI16. Branch protection: main requires the CI workflow's checks to pass before merge.
CI17. Last run: the most recent CI run on main is green (gh run list --branch main --limit 5).
      A red run is a FAIL, never "pre-existing".
CI18. Drift governance: repo is covered by the portfolio audit (template-drift-audit.yml,
      Mondays 09:00 UTC in danielvm-git/.github) or an equivalent check exists.

H. Verdict
Print READY only if A-G have no FAIL. Otherwise print NOT READY, list FAILs ordered by the
sequence in docs/references/project-setup-checklist.md, and name the next skill to run.
```

---

# Brownfield variant (existing codebase)

Differences from greenfield: the code already exists, so you **derive** specs from it instead of
inventing them, and you must pin current behavior with tests **before** changing anything.
Never overwrite an existing `CLAUDE.md`, `CONVENTIONS.md`, or `specs/` file; merge into it.

## Recommended skill sequence (brownfield)

| # | Phase | Skill | Output that proves it ran |
|---|-------|-------|---------------------------|
| 0 | Bootstrap | `survey-context --tour` | Skills installed |
| 1 | Intake | `elaborate-spec --audit` (if a foreign plan/PRD exists) | READY / NOT READY report |
| 2 | Intake | `migrate-spec` (only if GSD, spec-kit, or BMAD artifacts exist) | bigpowers YAML layout, merged, not clobbered |
| 3 | Baseline | `kickoff-branch` then `reset-baseline` | Deps installed, clean tree, recorded test baseline |
| 4 | Discover | `survey-context --map` | `specs/tech-architecture/tech-stack.md` derived from code |
| 5 | Discover | `survey-context` | `state.yaml` handoff, lifecycle phase identified |
| 6 | Initiate | `seed-conventions` (merge mode) | `CONVENTIONS.md`, agent file, `specs/` tree, existing rules preserved |
| 7 | Initiate | `guard-git` + `wire-ci` (adopt the portfolio template pair, see section G) | Hooks and CI added without breaking existing ones |
| 8 | Design | `define-language`, `grill-me --domain` | Glossary from real code vocabulary; ADRs recording decisions already in force |
| 9 | Design | `deepen-architecture` | Refactor candidates (not applied yet) |
| 10 | Plan | `elaborate-spec`, `plan-work`, `plan-release`, `plan-work` | Scope limited to the change, stories, tasks with `verify:` |
| 11 | Plan | `assess-impact` (mandatory here) | `specs/IMPACT_LATEST.md` blast radius |
| 12 | Plan | `plan-work --tests` + `security-review` | Characterization-test plan, threat model |
| 13 | Plan | `plan-work --refactor` (if restructuring) | `specs/REFACTOR_LATEST.md`, tiny commits |
| 14 | Gate | `orchestrate-project` | `project_cycle` set |
| 15 | Build | `kickoff-branch` then `build-epic` | Worktree, green baseline, red test first |

Optional: `fix-bug --log-only` to log existing bugs to `specs/bugs/registry.yaml`, `constitution.md B1`.

## Brownfield prompt

```text
Audit this EXISTING repository for bigpowers adoption readiness. READ-ONLY: edit nothing.
Use rtk-prefixed commands where available. For each item output PASS, FAIL, or N/A with one
line of evidence. Do not dismiss any red gate as pre-existing: log it as a FAIL. End with a
table of FAILs mapped to the fixing skill, in run order.

A. Baseline truth (before any spec work)
 1. Working tree is clean and on a known branch; note HEAD hash.
 2. Dependencies install from a clean clone using documented commands.
 3. Build, lint, and test commands are identified; run each and record exact pass/fail counts.
 4. Any red or flaky test is listed by name. Each needs an entry in specs/bugs/registry.yaml
    (inspect-quality) or an explicit fix (quick-fix / fix-bug) before forward work.
 5. Test coverage or a coverage gap map exists for the modules the planned change touches.

B. Existing assets preserved
 6. Existing CLAUDE.md/AGENTS.md/CONVENTIONS.md/README rules were merged, not replaced
    (git log shows additive changes only; no deleted rules).
 7. Foreign planning artifacts (GSD, spec-kit, BMAD, or any legacy Markdown plan) are either
    migrated (migrate-spec) or explicitly archived; none are left as a competing source of truth.
 8. Existing hooks, CI workflows, and linters still run after bigpowers wiring.

C. Derived specs (from code, not invention)
 9. specs/tech-architecture/tech-stack.md exists and lists: languages, frameworks, entry points,
    module map, data stores, external services, error-handling and API-shape conventions.
10. Claims in tech-stack.md are verifiable: spot-check 5 paths/modules it names exist.
11. Glossary uses terms found in the code (class, table, route names), with ambiguities flagged.
12. ADRs exist for decisions already in force (stack, DB, auth, hosting), marked as retroactive.
13. Known tech debt and hotspots are recorded (churn, large files, missing tests), e.g. via
    scripts/bp-churn-rank.sh if present.

D. Conventions, guard rails, specs tree
14. CONVENTIONS.md has Commands table and Preflight matching the commands recorded in A.3.
15. specs/ tree exists with non-empty state.yaml, release-plan.yaml, execution-status.yaml,
    product/SCOPE_LATEST.yaml, product/VISION_LATEST.yaml; all YAML parses.
16. main protected, pre-commit hooks and CI run Preflight; Preflight is green on main.
17. Never-do list covers legacy areas agents must not touch (generated code, vendored deps,
    migrations, secrets).

E. Change planning (brownfield-specific)
18. Scope states what changes AND what must stay untouched (explicit non-goals).
19. specs/IMPACT_LATEST.md lists dependents, affected stories, and test coverage for each
    module to be changed.
20. Characterization tests are planned or exist for untested code on the change path; they are
    scheduled BEFORE the first behavior change.
21. If restructuring: specs/REFACTOR_LATEST.md breaks it into tiny, individually green commits.
22. Every story has a -tasks.yaml with a runnable verify: command; story tags present;
    trace-stories --strict passes if the script exists.
23. Threat model exists for touched surfaces (SECURITY_PLAN_LATEST.md); security-review run on
    any auth, input, or data-handling path.
24. Backward-compatibility and rollback notes exist for data, API, and config changes.

F. Orchestration readiness
25. state.yaml project_cycle shows discover, elaborate, plan completed; handoff.next_skill set.
26. execution-status.yaml: all stories pending, none started out of WSJF order.
27. No story in build without a worktree/branch (kickoff-branch) and a recorded green baseline.
28. First task of first story is a failing (or characterization) test written before code.

G. CI/CD best practices (source: danielvm-git/.github discussion #32, "Portfolio CI/CD Architecture")
   Applies when the repo is hosted on GitHub. Mark N/A with a reason if the project has no
   deployable artifact (CD items only) or is not on GitHub. Evidence = file path + line.
CI1. Template adoption: .github/workflows/ holds a local copy of the stack-matching template
     pair (test-build-release.yml + deploy.yml). It does NOT call another repo with
     "uses: danielvm-git/.github/...@" for the pipeline itself.
CI2. Stack match: template matches the stack (static, node, python, go, monorepo, fullstack,
     php, swift, pages). Swift has CI only (standalone, no deploy.yml).
CI3. Drift: workflow version/header matches the current workflow-templates/ in
     danielvm-git/.github (run scripts/audit-template-versions.sh there, or diff manually);
     report any mismatch with workflow-templates/CHANGELOG.md.
CI4. Decoupled stages: CI triggers on pull_request and push to main. deploy.yml triggers ONLY
     via workflow_run on the CI workflow name ("Test Build Release"), main only, and only
     when the CI conclusion is success.
CI5. CI contents, in order: preflight + Conventional Commits check; lint; typecheck; test;
     build; release (main only). Each stage that the stack supports is present.
CI6. Release engine: release job uses big-release (with git author/committer identity and
     root VERSION sync) or semantic-release (release_tool input), runs on main only, and has
     contents: write. Version-bump pushes use [skip ci].
CI7. Single build: build happens once in CI. deploy.yml contains no build/compile step; it
     deploys the exact SHA from the artifact.
CI8. Boundary artifact: CI uploads deploy-meta.json (sha, ref, app_type) with 3-day retention;
     deploy.yml downloads and validates it before deploying.
CI9. Concurrency: CI has cancel-in-progress: true; deploy.yml has cancel-in-progress: false.
CI10. Deploy action: deploy uses actions/bigbase-deploy@v1 (or a documented equivalent for the
      target), pinned to a version, not a branch.
CI11. Post-deploy verification: health check against site_url with a retry loop; site_url is
      set (not the "https://CHANGE-ME.bigbase.click" placeholder).
CI12. Inputs set deliberately: site_url, release_tool, node_version (or language version),
      type_checker (Python), node_subdir (monorepo).
CI13. Least privilege: top-level permissions are minimal; write scopes are granted per job
      (contents: write only on release). Third-party actions are pinned to a version or SHA.
CI14. Secrets: none in workflow files or repo; deploy secrets come from repo/org secrets or
      environments; production environment protection is configured if deploys are prod.
CI15. Local parity: the commands CI runs equal the Preflight in CONVENTIONS.md, so local
      green means CI green.
CI16. Branch protection: main requires the CI workflow's checks to pass before merge.
CI17. Last run: the most recent CI run on main is green (gh run list --branch main --limit 5).
      A red run is a FAIL, never "pre-existing".
CI18. Drift governance: repo is covered by the portfolio audit (template-drift-audit.yml,
      Mondays 09:00 UTC in danielvm-git/.github) or an equivalent check exists.

H. Verdict
Print READY only if A-G have no FAIL. Otherwise NOT READY, FAILs ordered by the brownfield
sequence in docs/references/project-setup-checklist.md, and the next skill to run.
```
