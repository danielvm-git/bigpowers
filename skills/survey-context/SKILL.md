---
name: survey-context
model: haiku
metadata: {bigpowers-effort: standard}
description: Per-task context bootstrap — reads existing specs/ and tech-architecture docs to map the current lifecycle phase and suggest the next skill. Use at the start of any task, when returning after a break, or when unsure what to do next. For deriving a tech-stack doc from scratch, use map-codebase first.
---


# Survey Context

Read the project's current state and give a phase map + next-skill recommendation. This is the "where am I?" skill — run it at the start of every task.

> **Use this vs map-codebase:** `survey-context` consumes existing specs and docs (fast; does not re-derive). `map-codebase` builds the tech-stack doc from scratch by scanning the codebase. Run `map-codebase` when `specs/tech-architecture/tech-stack.md` doesn't exist yet; run `survey-context` when it does.

> **HARD GATE** — Read specs/ files before suggesting next steps. If state.yaml is stale or contradicts the codebase, request clarification rather than assuming intent.

## Process

> **Timing:** `bash scripts/bp-timing.sh start survey-context` at invocation; `bash scripts/bp-timing.sh end survey-context` before handoff.

### 1. Read CONVENTIONS.md

If `CONVENTIONS.md` exists at the project root, read it first. It contains the rules all agents must follow in this project.

### 2. Read specs/ (YAML-first)

Scan the `specs/` directory if it exists:

```
specs/
├── state.yaml                  → session: active_flow, epic, git, handoff
├── release-plan.yaml           → target version, WSJF epic index
├── execution-status.yaml       → flat story/epic status
├── planning-status.yaml        → discover-phase checklist (optional)
├── product/
│   ├── VISION_LATEST.yaml
│   ├── SCOPE_LATEST.yaml
│   └── GLOSSARY_LATEST.yaml
├── tech-architecture/            → tech-stack.md, TEST_PLAN, etc.
├── epics/                      → eNN-slug/ capsule dirs (epic.yaml + eNNsYY-tasks.yaml)
└── bugs/                       → BUG-*.md + registry.yaml
```

For each YAML file found, note: exists? keys populated? `handoff.next_skill`?

Legacy markdown (`specs/archive/STATE.md`, `RELEASE-PLAN.md`) is **not** SoT if YAML exists.

→ verify: `bash scripts/validate-specs-yaml.sh`

### 3. Read AGENTS.md

If `AGENTS.md` exists at the project root, read it for project context (stack, commands, architecture, conventions).

### 4. Check VCS state

```bash
git status --short; git log --oneline -5; git branch --show-current
```

### 5. Map the lifecycle phase

Based on what you've found, identify which phase this project is currently in. Detect the phase from what exists on disk and from git state — treat `specs/state.yaml` as one signal to cross-check, not the source of truth:

| Phase | Signals |
|-------|---------|
| **Scope** | No `specs/product/SCOPE_LATEST.yaml` yet |
| **Plan** | SCOPE + `specs/release-plan.yaml` exist; on `main`/`master` |
| **Build** | On a feature branch with code changes |
| **Verify** | Changes complete; `verify-work` not yet run (no fresh evidence in `specs/verifications/`) |
| **Review** | Verified; PR open, tests passing |

**Bug overlay** (not a phase — can co-exist with any phase): open `specs/bugs/BUG-*.md` with no active fix branch. Flag it alongside the phase above.

### 6. Suggest next skill

Based on the phase and state, recommend the most useful next step:

- **If in Scope phase**: Suggest `scope-work` next.
- **If in Plan phase and on `main`**: Suggest `kickoff-branch` next.
- **If in Build phase**: Suggest `develop-tdd` for the active story.
- **If in Verify phase and the story changed UI**: Suggest `audit-ux` until `<story>-ux-review.md` says `verdict: pass`. Then suggest `audit-ui` until `<story>-ui-review.md` says `verdict: pass`.
- **If in Verify phase**: Suggest `verify-work` (UAT).
- **If a Bug overlay is present**: Suggest `investigate-bug` next.

Example:
```
Phase: Build
Active branch: feat/e02-verify
release-plan.yaml: v3.0.0, 10 epics
active_epic_id: e02

Suggested next: develop-tdd (active story e02s01)
```

Be specific — name the exact skill and why. If multiple options exist, list them in priority order.

### 7. Surface blockers

If something looks wrong:
- Broken tests in the baseline
- Open `specs/bugs/BUG-*.md` with no active fix branch
- Epic shards missing `verify:` on tasks
- `validate-specs-yaml.sh` fails
- Git hash in `state.yaml` stale vs `git rev-parse`

Report blockers first, before recommendations.

## Utility outputs

### list-epics (absorbed)

Loop through all `specs/epics/*/epic.yaml` files and print a summary of story counts per epic. Useful for understanding overall project scope and epic distribution.

### check-gates (absorbed)

Print `active_flow`, validate YAML, then show `git status`. Use before handoffs or context transitions.


