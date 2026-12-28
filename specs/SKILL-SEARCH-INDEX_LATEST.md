# Skill Search Index (auto-generated)

Regenerate: `bash scripts/build-skill-index.sh`

| name | model | description |
|------|-------|-------------|
| align-grid | sonnet | "TOMBSTONE — removed. Kept until 3.0.0." |
| assess-impact | sonnet | Analyze the blast radius of a proposed change before any code is written. Maps dependents, affected stories, and test coverage. Produces specs/IMPACT_LATEST.md. Use before plan-work on any non-trivial |
| audit-code | haiku | Self-review checklist for the coding agent to run before dispatching a reviewer. Checks CONVENTIONS.md compliance, Boy Scout Rule, test coverage, types, and SOLID. Produces a pass/fail checklist. Use  |
| audit-plan | sonnet | "TOMBSTONE — merged into elaborate-spec. Kept until 3.0.0." |
| build-epic | sonnet | Eight-step epic build cycle — reads state.yaml, execution-status.yaml, and one epic capsule; updates status via bp-yaml-set or direct edit. Resume mode runs one step per invocation. Use instead of a |
| change-request | sonnet | "TOMBSTONE — merged into plan-release. Kept until 3.0.0." |
| commit-message | sonnet | "TOMBSTONE — merged into release-branch. Kept until 3.0.0." |
| compose-workflow | sonnet | "TOMBSTONE — merged into orchestrate-project. Kept until 3.0.0." |
| craft-skill | sonnet | "Write a skill and pass its validators, change one behind a benchmark (--evolve), or audit the whole catalog (--audit). Use to create, improve or review skills." |
| deepen-architecture | sonnet | "Find refactors that turn shallow modules into deep ones, guided by the domain language and ADRs. Use to improve architecture, make code testable, or design an API or interface twice with parallel sub |
| define-language | sonnet | Extract a DDD-style ubiquitous language glossary from the current conversation, flagging ambiguities and proposing canonical terms. Saves to specs/UBIQUITOUS_LANGUAGE_LATEST.md. Use when user wants to |
| delegate-task | sonnet | "Hand work to subagents: one task with two-stage review, several independent tasks in parallel (--parallel), or a diagnosis when a run stalls. Use to delegate, to dispatch agents, or when work appears |
| deploy | sonnet | "Build → verify artifact → deploy → wait → smoke deployment pipeline. Platform-agnostic (MCP or CLI), with configurable timeout, retry with exponential backoff, and integrated health-check. Th |
| design-interface | sonnet | "TOMBSTONE — merged into deepen-architecture. Kept until 3.0.0." |
| develop-tdd | sonnet | Test-driven development with red-green-refactor loop using vertical slices. Use for features (epic tasks) or bugs (specs/bugs/BUG-*.md). |
| diagnose-root | sonnet | "TOMBSTONE — merged into fix-bug. Kept until 3.0.0." |
| diagnose-stall | sonnet | "TOMBSTONE — merged into delegate-task. Kept until 3.0.0." |
| dispatch-agents | sonnet | "TOMBSTONE — merged into delegate-task. Kept until 3.0.0." |
| edit-document | sonnet | "TOMBSTONE — merged into simple-english. Kept until 3.0.0." |
| elaborate-spec | opus | "Turn a rough idea into a clear spec and scope file through dialogue, with no code. Use for a vague idea, to say what is in and out of scope, to audit a foreign plan (--audit), or to map an effort too |
| enforce-first | sonnet | "TOMBSTONE — now a rule in CONVENTIONS.md#tests. Kept until 3.0.0." |
| evolve-skill | sonnet | "TOMBSTONE — merged into craft-skill. Kept until 3.0.0." |
| execute-plan | sonnet | "TOMBSTONE — merged into build-epic. Kept until 3.0.0." |
| extract-design | sonnet | "TOMBSTONE — now the script scripts/extract-design/scripts/extract.js. Kept until 3.0.0." |
| find-way | sonnet | "TOMBSTONE — merged into elaborate-spec. Kept until 3.0.0." |
| fix-bug | sonnet | "Bug flow, from report to landed fix: log, root cause, red-green, prove, release. Use when the user reports a defect or a QA session, when a gate is red, or to ask whether a fix holds. Flags: --diagno |
| gate-trace | sonnet | "TOMBSTONE — now the script scripts/run-gate-trace-verify.sh. Kept until 3.0.0." |
| generate-allure-report | sonnet | "TOMBSTONE — now the script scripts/generate-allure-report.sh. Kept until 3.0.0." |
| grill-me | sonnet | "Stress-test a plan by relentless questioning until every decision is resolved. Use when the user says grill me, wants a plan challenged against real library docs, or against the domain model (--domai |
| grill-with-docs | sonnet | "TOMBSTONE — merged into grill-me. Kept until 3.0.0." |
| guard-git | haiku | Block dangerous git commands (push, force push, reset --hard, clean, branch -D, checkout/restore .) and enforce Conventional Commits & Branch Protection before an AI agent runs them. Installs hook scr |
| harden-vps | sonnet | "TOMBSTONE — removed. Kept until 3.0.0." |
| hook-commits | sonnet | "TOMBSTONE — merged into wire-ci. Kept until 3.0.0." |
| inspect-quality | sonnet | "TOMBSTONE — merged into fix-bug. Kept until 3.0.0." |
| investigate-bug | sonnet | "TOMBSTONE — merged into fix-bug. Kept until 3.0.0." |
| kickoff-branch | haiku | Create an isolated Git worktree/branch or Jujutsu workspace, then verify a clean test baseline before code. Use when starting a feature or task. |
| maintain-wiki | sonnet | "TOMBSTONE — now the script scripts/generate-epics-wiki.sh. Kept until 3.0.0." |
| map-codebase | sonnet | "TOMBSTONE — merged into survey-context. Kept until 3.0.0." |
| migrate-spec | sonnet | Detect GSD, spec-kit, or BMAD spec artifacts and transform them into bigpowers YAML layout (state.yaml, release-plan.yaml, epics/, requirements/, plans/, ADRs). Use when migrating foreign spec docs. |
| model-domain | sonnet | "TOMBSTONE — merged into grill-me. Kept until 3.0.0." |
| orchestrate-project | sonnet | "Run a project through its six phases, advance the discover checklist, and chain skills into saved workflow recipes. Use to start or resume a whole initiative, or for a repeated skill sequence." |
| organize-workspace | sonnet | "TOMBSTONE — removed. Kept until 3.0.0." |
| plan-refactor | sonnet | "TOMBSTONE — merged into plan-work. Kept until 3.0.0." |
| plan-release | sonnet | "Sequence epics into specs/release-plan.yaml with WSJF order and BCP baselines. Use for a release index, when a requirement arrives mid-release, or to reorder the backlog." |
| plan-tests | sonnet | "TOMBSTONE — merged into plan-work. Kept until 3.0.0." |
| plan-work | opus | "Slice scoped work into vertical stories and plan each as tasks with runnable verify commands. Use before building, to plan a refactor (--refactor), a test plan (--tests) or AI evals (--evals)." |
| publish-package | sonnet | "TOMBSTONE — merged into deploy. Kept until 3.0.0." |
| quick-fix | sonnet | "Streamlined fast-path for trivial data-only fixes — no TDD, no branching ceremony. Collapses 6 skills into 2 for changes that are purely data with no logic risk. Aborts with fallback to investigate |
| release-branch | haiku | Make the merge/PR/keep/discard decision for a feature branch, verify coverage gates, create the PR with gh, and clean up the worktree. Use when a feature is done and ready to ship, or when user says " |
| request-review | opus | Dispatch a fresh reviewer agent with a clean context to critique the code after audit-code passes. The reviewer has no shared state with the coding agent and gives a genuine second opinion. Use after  |
| research-first | sonnet | Look-before-build — search registries, repo, existing skills, and web for prior art before implementing. Appends Prior Art to the spec. Use after survey-context and before elaborate-spec, when addin |
| reset-baseline | sonnet | "TOMBSTONE — removed. Kept until 3.0.0." |
| respond-review | sonnet | "TOMBSTONE — merged into request-review. Kept until 3.0.0." |
| run-benchmark | sonnet | "TOMBSTONE — now the script scripts/run-ab-eval.sh. Kept until 3.0.0." |
| run-evals | sonnet | "TOMBSTONE — merged into plan-work. Kept until 3.0.0." |
| run-planning | sonnet | "TOMBSTONE — merged into orchestrate-project. Kept until 3.0.0." |
| scope-work | sonnet | "TOMBSTONE — merged into elaborate-spec. Kept until 3.0.0." |
| search-skills | sonnet | "TOMBSTONE — now the script scripts/build-skill-index.sh. Kept until 3.0.0." |
| security-review | sonnet | > |
| seed-conventions | sonnet | Generate AGENTS.md (with CLAUDE.md and GEMINI.md symlinks) and CONVENTIONS.md for a brand-new project through a brief interview, and create the specs/ directory with evolved bigpowers structure (produ |
| session-state | haiku | Track implementation decisions and progress in specs/state.yaml to prevent context rot. Use at the start of a session to load context, and whenever a significant decision is made or a milestone is rea |
| setup-environment | sonnet | "TOMBSTONE — merged into kickoff-branch. Kept until 3.0.0." |
| simple-english | sonnet | "Write, edit and rewrite documents in simple English, with a lint script. Use to write a README or guide, tighten a document, or make docs easier to read." |
| simulate-agents | sonnet | "TOMBSTONE — merged into request-review. Kept until 3.0.0." |
| slice-tasks | sonnet | "TOMBSTONE — merged into plan-work. Kept until 3.0.0." |
| smoke-test | sonnet | "TOMBSTONE — merged into deploy. Kept until 3.0.0." |
| spike-prototype | sonnet | Throw-away prototype for unknown problem spaces. Output is learning notes in specs/archive/spikes/SPIKE-<name>.md, not production code. Use when the domain or technology is unexplored, when estimates  |
| stocktake-skills | sonnet | "TOMBSTONE — merged into craft-skill. Kept until 3.0.0." |
| survey-context | haiku | "Read the project state and say where you are and what comes next. Use at session start, on a first run (--tour), or to map an unfamiliar codebase into the tech-stack doc (--map)." |
| terse-mode | sonnet | "TOMBSTONE — now a rule in constitution.md#b0. Kept until 3.0.0." |
| trace-requirement | sonnet | "TOMBSTONE — now the script scripts/trace-stories.sh. Kept until 3.0.0." |
| using-bigpowers | sonnet | "TOMBSTONE — merged into survey-context. Kept until 3.0.0." |
| validate-contracts | sonnet | "TOMBSTONE — now the script scripts/validate-contracts.sh. Kept until 3.0.0." |
| validate-fix | sonnet | "TOMBSTONE — merged into fix-bug. Kept until 3.0.0." |
| verify-work | haiku | Multi-phase UAT gate — cold-start smoke, build, typecheck, lint, tests, step-by-step manual verification, gaps-closure loop. Use after build-epic or develop-tdd, before audit-code. |
| visual-dashboard | sonnet | Start a browser-based dashboard that visualizes architecture, implementation plans, and project status. Persists artifacts in .bigpowers/dashboard/. Reads specs/state.yaml, release-plan.yaml, epics, a |
| wire-ci | sonnet | "CI pipeline setup with bundled, forge-neutral templates and local validation. Detects the forge from the git remote, generates workflows for supported forges, and skips honestly for the rest. The CI  |
| wire-observability | sonnet | "TOMBSTONE — now a rule in constitution.md#b1. Kept until 3.0.0." |
| write-document | sonnet | "TOMBSTONE — merged into simple-english. Kept until 3.0.0." |
