# Fork Changes Ledger

Stable IDs for every intentional difference between this fork
(`bertalanv/bigpowers-berszi`) and upstream (`danielvm-git/bigpowers`).

Rules:

- One ID per logical change, never per commit. IDs are stable across rebases.
- Reference the ID in commit messages (e.g. `(FORK-003)`) and in upstream PRs.
- When rebasing onto upstream, re-verify each entry's "Files" list still applies.
- Local-only notes (session state, experiments) stay in `personal/` (gitignored);
  this file tracks only differences that ship to the fleet.

Upstream base for all current entries: `6facf0b1` (v2.96.11).

---

## FORK-001 — Fleet operations docs and ignore rules

- **Status:** active
- **Fork commits:** `1418248b`, `c4515111`, `dea13633`
- **Files:** `.gitignore`, `personal/README.md`
- **Why:** 10-VM agentic swarm needs fork operations documented; `personal/`
  holds local-only tracking (e.g. `personal/VERSION.md`) and must not ship,
  except `personal/README.md`.
- **Upstream PR:** n/a (personal ops)

## FORK-002 — Pi skills-only manifest

- **Status:** active — conflicts with upstream OMP smoke test
- **Fork commit:** `ba7aabef`
- **Files:** `package.json`
- **Why:** removed `pi.prompts` so Pi registers skills only and prompt
  templates don't create duplicate slash commands.
- **Known conflict:** `scripts/validate-omp-extension.sh` and
  `scripts/omp-smoke.ts` still require `pi.prompts`; OMP gates fail until
  this is reconciled with upstream.
- **Upstream PR:** candidate — skills-only registration is generally useful.

## FORK-003 — Hide unused skills from system prompt

- **Status:** active
- **Fork commit:** `55e0f83d` + sync-pipeline follow-up
- **Files:** 56 × `skills/*/SKILL.md` (+1 line each), 56 × `.pi/skills/*/SKILL.md`
  (regenerated), `skills-lock.json`, `scripts/lib/srp-engine.js`,
  `scripts/lib/adapter-render-all.sh`, `scripts/lib/sync-render.sh`,
  `scripts/lib/skill-common.sh`, `scripts/adapters/pi.sh`
- **Why:** 56 skills were unused for months; their catalog entries cost
  ~7.5k tokens per session in `<available_skills>`. Each hidden skill gets
  `disable-model-invocation: true`: Pi's `formatSkillsForPrompt` drops it
  from the system prompt, while `/skill:<name>` invocation still resolves
  (`_expandSkillCommand` has no visibility filter). 24 skills keep full
  descriptions based on observed usage.
- **Sync pipeline (required for the flag to ship):** the Parse→IR→Render
  pipeline (`srp-engine.js` → NUL stream → `adapter-render-all.sh` →
  `pi.sh`) dropped the flag, so the shipped `.pi/skills/` copy never
  carried it. The flag is now a 6th IR field, rendered only by the pi
  adapter (other tools don't understand it). Two skills sat exactly at the
  120-line cap and lost one redundant blank line each.
- **Parser fix (same bug class):** `parse_frontmatter`/`parse_frontmatter_okf`
  in `skill-common.sh` used `^[a-zA-Z_]+:` / `^[a-z]+:` to detect the next
  frontmatter field — hyphenated keys like `disable-model-invocation:` were
  mis-parsed as description continuation. Regexes now allow `-`.
- **Upstream PR:** strong candidate — the mechanism is Pi-native and
  per-skill; the pipeline + parser fixes are upstream bugs worth fixing
  there too.

## FORK-004 — Strip CLAUDE.md references from visible skills

Visible skills point at `AGENTS.md` instead of `CLAUDE.md`. `run-benchmark`
hidden. 23 visible skills.

## FORK-005 — Remove Jujutsu references from visible skills

Git-only: `commit-message`, `kickoff-branch`, `release-branch`,
`survey-context`.

## FORK-006 — Strip epic/story provenance from visible skills

`<!-- story: -->` tags and `eXXsYY` parentheticals removed from visible
skills and supporting files.

## FORK-007 — Permanent team-pr mode, branch-only kickoff

`kickoff-branch` creates a plain branch (no worktree); `release-branch`
always `gh pr create` → merge (no modes, no `land-branch.sh`).

## FORK-008 — Clean automated/orchestration modes from visible skills

Removed `--gate`/`--fast`/`--lightweight`/`--smoke`/`--cli`/`--hotfix`,
`bug_cycle` state machines, subagent mandates; rewrote `survey-context`,
`fix-bug`. Rebased onto upstream (40 commits) and regenerated renders.

## FORK-009 — Hide commit-message skill, route review to release-branch

`commit-message` hidden via `disable-model-invocation` (conventions
moved to `CONVENTIONS.md`; still invocable via `/skill:commit-message`).
`request-review` and `respond-review` now offer `release-branch`;
`audit-code` handoff and `validate-fix` suggestion route to
`release-branch`; `release-branch` Step 5 no longer runs
`commit-message` first. 22 visible skills.

## FORK-010 — Sync with main before shipping (merge-first)

`release-branch` Step 1.5 runs `scripts/sync-main.sh`: fetch, trial
probe, rebase short branches (≤10 commits), merge story branches;
bookkeeping-only conflicts (`specs/` ledgers) resolved mechanically
by `scripts/lib/resolve-bookkeeping.py` (union / three-way narrative),
code conflicts abort. Re-verify after sync. `kickoff-branch` stops
on non-fast-forward pull. `git-integration.md` conflict section
rewritten (merge-first, `--force-with-lease`, drop `merge --no-ff`).

## FORK-011 — Landing bookkeeping on the branch, before the PR

`release-branch` Step 5.5: flip `execution-status`, release agent
lock, update `state.yaml` handoff, record cycle time — one
`chore(state)` commit on the feature branch. Eliminates the
post-merge spec-only PR ritual (88 in ebilling, median 4.1 min after
merge). `lead_time_minutes` now measures first-commit → PR creation
(accepted approximation).

## FORK-013 — Per-machine guard opt-out via flag file

`extensions/omp-hooks.ts` no longer installs its `tool_call` guard
handler unconditionally. When `<agent dir>/bigpowers-guard.disabled`
exists, the factory skips only the bash guard; skills and the
`bigpowers_skill` tool still load. pi-berszi's `guard` feature owns
the flag (`/berszi guard on|off`, re-read on every factory run, so
`/reload` applies a toggle). The guard used to block `gh pr merge`
in every repo pi-berszi runs in, including repos that never use
bigpowers; the flag makes the guard a per-machine choice.

## FORK-014 — audit-ui: review and iterate the built UI before verify-work

- **Status:** active
- **Files:** `skills/audit-ui/` (new, visible: 23 visible skills),
  `skills/develop-tdd/SKILL.md` (handoff), `skills/verify-work/SKILL.md`
  (step 4d UI review gate, description), `skills/survey-context/SKILL.md`,
  `scripts/check-skill-size.sh`, `scripts/lib/srp-engine.js`,
  `scripts/validate-doctrine.sh` (critical-path lists),
  `docs/references/workflow-steps.md` (Step 4b), `docs/WORKFLOW-SOP-v2.md`,
  `NOTICES.md`, regenerated renders.
- **Why:** the lifecycle delivered behaviour (backend, wired frontend) and
  nothing watched the rendered UI. Planning visual work inside develop-tdd is
  wasteful: UI iteration starts from seeing the built screen. `audit-ui` runs
  after develop-tdd: code checks on the diff's added lines (`scan-diff.sh`), a
  rendered probe at every width and theme (`probe-ui.mjs`: covered text,
  overflow, truncation, contrast, focus walk, targets, names, house style,
  protected inventory), a fresh-context screenshot review, a P0/P1/P2 report,
  owner verdicts, fixes in `preserve` mode, and tests updated in the repo's
  own style. verify-work blocks until the report says `verdict: pass` or
  `waived`. Rules restate Hallmark, modern-web-guidance and anti-slop-frontend
  in our own words (`references/SOURCES.md`); the probe was calibrated on
  GOV.UK (zero P0/P1) and tailwindcss.com.
- **Wiring side effect:** develop-tdd and verify-work were edited, so they
  now pass `validate-agentic-ste.sh --strict` (6 long sentences split).
- **Not wired:** the hidden `build-epic` / `orchestrate-project` cycles and the
  generated `specs/conventions-wiki/` mandate list (its CONVENTIONS source no
  longer exists).
- **Catalog freeze:** the SKILL.md carries a `freeze-exception` marker; the
  skill is unrelated to the upstream e54-e59 migration.
- **Upstream PR:** candidate once proven on a fork project (ebilling).

## FORK-015 — audit-ux: walk and stress-test the built screens as a persona

- **Status:** active
- **Files:** `skills/audit-ux/` (new, visible: 24 visible skills),
  `skills/develop-tdd/SKILL.md` (handoff to audit-ux), `skills/audit-ui/SKILL.md`
  (description: after audit-ux), `skills/verify-work/SKILL.md` (step 4d needs
  both reports; UAT starts from the audit-ux recording), `skills/survey-context/SKILL.md`,
  `skills/scope-work/SKILL.md` (`serves[]` persona IDs), `scripts/check-skill-size.sh`,
  `scripts/lib/srp-engine.js`, `scripts/validate-doctrine.sh` (critical-path lists),
  `scripts/generate-skill-index.sh` (Verify phase), `docs/references/workflow-steps.md`
  (Step 4a), `docs/WORKFLOW-SOP-v2.md`, `NOTICES.md`, regenerated renders.
- **Why:** audit-ui judges how one screen looks; nothing walked the built flows
  as a user, beyond the acceptance criteria. `audit-ux` runs after develop-tdd
  and before audit-ui. It bootstraps personas (1 to 3) and its config, checks
  readiness, and writes a budgeted plan (60 agent steps, 15 machine minutes by
  default) that the owner approves. The agent walks the happy paths with
  `walk.mjs` (a step driver that records), answering four cognitive-walkthrough
  questions per step. `replay.mjs` replays the recording in 17 passes: fuzz
  (test values per field type, Hungarian formats and checksummed tax numbers
  and IBANs), flow (double submit, refresh, leaving a changed form, expired
  session, signed-out bookmark), fault (12 injected API failures and the seven
  error checks), volume (0, 3, 300 records), crawl, role, keyboard, mobile,
  log, odd data, states, collation, sibling comparison, slow device, wording,
  business-error recipes, effort counts. The report holds P0/P1/P2 findings and
  proposals grounded in walk evidence (34 patterns, such as save-and-new); the
  owner's proposal verdicts go to a decisions log so a rejected idea never
  returns. verify-work blocks until the UX report says `verdict: pass` or
  `waived`.
- **Proof:** `scripts/check.mjs` (fast, the `→ verify:`) and
  `replay.mjs --self-test` against `fixtures/app`, a test app in a bad and a
  good variant: every pass flags its rules on bad and stays silent on good.
- **Wiring side effect:** scope-work was edited, so it now passes
  `validate-agentic-ste.sh --strict` (2 long sentences split).
- **Catalog freeze:** the SKILL.md carries a `freeze-exception` marker.
- **Upstream PR:** candidate once proven on a fork project (ebilling).

## FORK-016 — universal ui-review.yaml: one template, discovered per repo

- **Status:** active
- **Files:** `skills/audit-ui/templates/ui-review.yaml` (rewritten),
  `skills/audit-ux/templates/ui-review.yaml` (identical copy; the old
  `ui-review-ux.yaml` overlay is deleted), `scripts/discover-ui-review.mjs`
  in both skills plus `fixtures/discover/{m2m,ebilling-like}` (identical
  copies), `skills/audit-ui/REFERENCE.md` § 1, `skills/audit-ui/SKILL.md`
  step 1 and verify, `skills/audit-ux/REFERENCE.md` § 1 and § 2,
  `skills/audit-ux/SKILL.md` (config row and verify).
- **Why:** the first audit-ux runs each rediscovered the same facts —
  which package is the web app, the base URL, the Playwright Docker image,
  the design document. The config is now universal: every key has a default
  in one template, and `discover-ui-review.mjs` drafts the repo-specific
  values from evidence (package files, Playwright config, Docker wrappers,
  design documents, `.env.example`). It invents nothing: unseen values stay
  empty with `NEEDS OWNER`. The owner sees only those lines.
- **Proof:** `--self-test` (11 assertions over the two fixture trees) and
  live runs against simpletax_m2m and ebilling: m2m produced a complete
  draft (docker, `v1.63.0-noble`, `localhost:5173`, `^frontend/`); ebilling
  produced a correct draft (`^apps/web/`, `v1.63.0-jammy`, clean-preflight)
  with exactly three honest gaps: base URL, sign-in command, probe argument.
- **Upstream PR:** candidate with FORK-014/015.

## FORK-017 — audit-ux repo setup as a reference checklist, not story work

- **Status:** active
- **Files:** `skills/audit-ux/references/SETUP.md` (new),
  `skills/audit-ux/SKILL.md` (setup gate, no persona drafting),
  `skills/audit-ux/REFERENCE.md` § 1 (setup key) and § 2 (setup gate),
  `skills/audit-ux/audit-ux.feature` (setup scenarios),
  `scripts/discover-ui-review.mjs` in both skills (emits the `setup:`
  marker block).
- **Why:** the first story run used to mix repo setup with the audit:
  personas, config and sign-in commands got drafted under story pressure.
  Setup is now one-time, owner-triggered work in `references/SETUP.md`
  (the render inlines only REFERENCE.md, so the skill body stays clean).
  It ends with a `setup: done` marker; audit-ux stops without it.
- **Upstream PR:** candidate with FORK-014/015/016.


## FORK-018 — release-branch merges directly, no merge-pr.sh gate

- **Status:** active
- **Files:** `skills/release-branch/SKILL.md` (Ship path, Step 6, Step 8),
  regenerated renders via `scripts/sync-skills.sh`.
- **Why:** Step 6 sent every merge through upstream e94's
  `scripts/merge-pr.sh` (risk tier from `specs/risk-paths.yaml`, exit 3
  handing the exact `gh pr merge` command to a human). That was the
  FORK-008 adoption of the upstream rebase, and it undid the FORK-007
  ship path (`gh pr create` → `gh pr merge --squash`). Step 6 now
  verifies the exact head with `wait-for-ci.sh --commit` (or the repo's
  local preflight where there is no GitHub Actions) and merges directly
  with `--squash --delete-branch --match-head-commit`, so a moved head
  fails instead of merging unchecked. FORK-007/010/011 (permanent
  team-pr, sync-main, on-branch bookkeeping) are unchanged. The
  `merge-pr.sh` / classifier / guard rules themselves are untouched:
  this fork change removes the skill mandate only; the guard is a
  per-machine choice via FORK-013.
- **Upstream PR:** no (fork-only reversal of the e94 adoption).
