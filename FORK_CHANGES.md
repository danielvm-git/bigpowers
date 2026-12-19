# Fork Changes Ledger

Stable IDs for every intentional difference between this fork
(`bertalanv/bigpowers`) and upstream (`danielvm-git/bigpowers`).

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
