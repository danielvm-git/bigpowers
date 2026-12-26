# Scripts Lean Map — before the Node-only port

Date: 2026-12-07. Status: proposal (nothing deleted or ported yet).

Question: do we need all the scripts? Map the value streams first, remove waste, and port to Node
only what survives.

## Inventory

| Item | Count |
|------|-------|
| Script files (`scripts/`, `tests/`, `hooks/`, `skills/*/scripts/`) | ~305 files, ~29k lines |
| Python | 47 `.py` files, ~7.0k lines, plus inline `python3`/`$PYTHON` in ~35 shell scripts |
| Verification gates (`run-verification-gates.sh`) | 66 gates, 255 s in CI. The top 4 take 170 s (67 %) |
| Shipped to users | Everything. `.npmignore` does not exclude `scripts/` or `tests/` |
| Linked into each user project | The whole `scripts/` tree (`bigpowers init`) |

## Value stream A: end user (the customer)

```
npm i -g bigpowers
  → bigpowers setup
      → sync-skills.sh --distribute-only → srp-engine.py   ← PYTHON + jq + yq, renders 80 skills × N targets
      → link skills/hooks into ~/.claude, ~/.gemini, …
  → bigpowers init (per project)
      → symlink ENTIRE scripts/ (~250 files) + specs/ scaffold
  → daily: agent reads SKILL.md → `bash scripts/X.sh` in the user's project; hooks run on every tool call
```

| Waste (lean) | Evidence | Countermeasure |
|--------------|----------|----------------|
| **Overprocessing.** The package re-renders at install what it already ships rendered. | `install-run.js:57` runs `sync-skills.sh --distribute-only` → `srp-engine.py`. The rendered `.cursor/`, `.gemini/`, `.pi/`, … are in git and in the tarball. | Render once at publish time (`prepack` or the release job). Install only links files. **This removes Python from the install path with no port.** |
| **Inventory.** Users get ~250 scripts, 66 gates, the A/B research harness and tests. | `.npmignore`, `initProject()` | Split the consumer tier from maintainer tooling. Ship and link only the consumer tier. |
| **Defects.** Python environment problems become user bugs. | BUG-…-setup-pyyaml-missing, BUG-…-python-interpreter-fragility, `python-env.sh`, `simple_yaml.py` fallback, gates g11-gitignore-venv, setup-no-pyyaml | These go away when Python goes away. |
| **Motion.** `bigpowers init` claims the user's `scripts/` directory. | `initProject` refuses when the user already has a `scripts/` | Link to `.bigpowers/scripts/` (or call through `bigpowers run <name>`). |

## Value stream B: maintainer (develops bigpowers)

```
edit SKILL.md → sync-skills (render 13+ targets) → compliance (46 s) → 66 gates (255 s) → trace-stories
  → CI repeats all of it (sync 78 s + gates 275 s + story-verify 87 s) → semantic-release
```

| Waste | Evidence | Countermeasure |
|-------|----------|----------------|
| **One gate per bug.** Every fix adds a `test-*.sh` and a gate. | 66 gates. 19 `golden-*` scripts and ~40 `test-*.sh` | When a script is ported, fold its regression tests into `node:test`. Keep gates that protect a customer outcome. |
| **Gates that test gates.** | g04-selftest, g13/g14/g15/g16 `--self-test`, test-golden-gate-runner | Keep one runner self-test. |
| **The orphan gate rewards wiring over deletion.** | G13 fails on any unreferenced script, so the fix becomes "add a reference". | After the cleanup, G13 should fail on dead code. Do not paper over it. |
| **Research code in the product tree.** | A/B eval harness (e58): ~2.6k lines, 2.4k of them Python. It is not in a gate or in CI. | Move it to its own repo or branch, or delete it. |
| **One-shot generators and migrations kept forever.** | wave_b hub codegen (786 Python lines, e45s22), convert-legado, enrich-epics-from-archive, okf-add-references, verify-e83 | Delete. Git history keeps them. |
| **The same rule copied many times.** | Git guard rules: Python + TS + 2 shell hooks + git-guardrails-core + hermes Python + cline/kilocode TS + 5 copies of `pre-tool-git-guard.sh` | One JS module (`scripts/lib/git-argv.js`) that every harness hook calls. |

## Proposed lean set

### Tier 1: consumer runtime (ship, link in user projects, Node-only)

Scripts that skills run against the **user's** project (~30 entry points):

`bp-timing` · `bp-yaml-set` · `bp-yaml-snapshot` · `bp-read-agents` · `bp-churn-rank` · `bp-opensrc-check` ·
`land-branch` · `sync-status-from-epics` · `validate-specs-yaml` · `audit-compliance` (+ runner/judge/report libs) ·
`trace-stories` · `check-blind-spots` · `run-gate-trace-verify` · `check-spec-drift` · `record-cycle-time` ·
`run-smoke` · `check-import-boundaries` · `check-stale-locks` · `cleanup-worktrees` · `wait-for-ci` ·
`generate-allure-report` · `validate-contracts` · `verify-adversarial` · `verify-tdd-red-commit` ·
`run-story-verify` · `wire-ci` · `migrate-version` (+ 5 libs) · `check-spec-version-gap` ·
`skills/simple-english/scripts/ste_lint` · `skills/align-grid/scripts/grid_tokens` · `hooks/*` + `git-argv.js`

Python to port in this tier: ~2.4k lines (trace + blind spots 1.5k, `ste_lint` 0.45k, `grid_tokens` 0.2k, `yaml-tools` 0.1k,
`extract-story-verify` 0.1k) plus inline Python in ~15 shell scripts. Most inline Python only reads or writes YAML.
**One Node CLI (`bp-yaml get|set|validate|json`, on `js-yaml`, which is already a dependency) replaces most of it.**
Do not port each script one to one.

**Decision needed:** some skills call bigpowers-internal tooling from a user project:
`run-verification-gates.sh` (fix-bug, kickoff-branch), `sync-skills.sh`, `install.sh` (audit-code, seed-conventions).
In a user project these run bigpowers' own 66 gates. They should run the project's own test command from its CLAUDE.md instead.

### Tier 2: maintainer only (keep, do not ship, port when touched)

Renderer (`sync-skills.sh`, `srp-engine.py` family ~0.8k Python, `adapters/`, `targets.yaml`), validators (`validate-doctrine`,
`validate-skill-*`, `check-skill-links.py`, `check-catalog-drift`), `compile-rule-matrix`, docs/OKF/wiki generators, golden gates and tests,
`install.sh` (from source), `verify-distribution`, MCP/OMP smoke tests.

### Tier 3: delete

| Cluster | Lines | Note |
|---------|------:|------|
| A/B eval harness (`ab-eval.py`, `ab_*.py`, `ab-sandbox*`, `run-ab-eval.sh`, `tests/test_ab_*.py`) | ~2,600 | Update the e58 epic verify commands so story-verify does not call them |
| wave_b hub codegen (`generate-wave-b-hub.py`, `wave_b_hub_*.py`) | 786 | One-shot patcher |
| Python scaffolding (`python-env.sh`, `simple_yaml.py`, `atomic_write.py`, `requirements.txt`) | ~320 | Use `fs.renameSync` for atomic writes |
| Python-only gates (g11-gitignore-venv, test-golden-g11-worktree-venv, setup-no-pyyaml) | ~210 | No longer needed |
| One-shots (`convert-legado`, `enrich-epics-from-archive`, `okf-add-references.py`, `verify-e83`, `snapshot-catalog-baseline`, `generate-viz-graph`) | ~620 | Check `generate-context-bundle` before deleting it |
| Duplicate guard copies (5 × `pre-tool-git-guard.sh`, hermes `guard-git-plugin.py`, `git-guardrails-core.sh`, `block-dangerous-git.sh`) | ~400 | Thin wrappers around `git-argv.js` |

**Effect:** about 3.6k of the ~7.0k Python lines are deleted, not ported. What remains is ~2.4k consumer lines plus ~1.1k maintainer lines,
and the shared YAML CLI shrinks that further.

## Port order (pull by customer value)

0. **Fix main first.** CI on `main` failed its last 6 runs. Cause: a critical `cross-spawn` advisory (transitive) fails the
   `prod-dependency-audit` gate. Fix with `npm audit fix` (quick-fix). Nothing else can merge green until this is done.
1. **Render at publish, not at install.** Python, jq and yq leave the user install path. This is the biggest win for the smallest change.
2. **Delete Tier 3** and the gates and epic verify entries that point at it.
3. **Split Tier 1 from Tier 2.** `init` links only Tier 1, under `.bigpowers/`. `.npmignore` excludes Tier 2 and `tests/`.
4. **Add the `bp-yaml` Node CLI** and port the Tier 1 Python. Move each ported script's regression tests to `node:test`.
5. **Port the Tier 2 renderer and validators.** Then remove Python from CI and the docs.

## Progress

- **Step 0 done:** `fix/cross-spawn-advisory` (own branch from `origin/main`) bumps cross-spawn to 7.1.2.
  `prod-dependency-audit` passes.
- **Step 1 done:** `prepack` renders and stamps the package; setup skips the render when the stamp
  matches (BUG-2026-12-07-setup-renders-at-install). `npm pack --dry-run` ships the stamp, the 172
  Antigravity files and the Hermes/Zcode/Mimo renders. A git clone still renders at setup.

- **Step 2 done (dead clusters):** deleted the A/B eval harness (7 Python modules, sandbox, runners,
  10 `tests/test_ab_*.py`, harness inputs in `specs/benchmarks/ab/`; `ab/reports/` kept as history;
  *restored trimmed on 2026-12-22 for epics e56 and e88, gated in CI and left out of the npm package*),
  the wave_b hub codegen (5 Python files), `convert-legado.sh`, `enrich-epics-from-archive.sh` (+ npm script) and
  `generate-viz-graph.sh`. The done e58 capsule moved to `specs/epics/archive/`, so story-verify no longer runs
  its tests. About 10.2k lines removed, ~3.2k of them Python.
  **Kept after checking callers:** `okf-add-references.py` (called by `okf-post-sync.sh`), `snapshot-catalog-baseline.sh`
  (catalog-freeze procedure, e56), `generate-context-bundle.sh` (ADR-0007), `verify-e83.sh` (recorded e83 verification).
  Python helpers and Python-only gates wait for the port.

- **Step 4 done for inline Python (branch `feat/bp-yaml-tier1`):** `scripts/lib/bp-yaml.js` (js-yaml) replaces
  `yaml-tools.py`; `migrate-bundle.js` and `extract-story-verify.js` replace the migrate-version and story-verify
  Python. Ported: bp-yaml-set, bp-timing, sync-version-mirrors, check-stale-locks, bp-opensrc-check,
  record-cycle-time, validate-specs-yaml, validate-contracts, check-spec-drift, generate-allure-report,
  sync-status-from-epics, check-import-boundaries, run-smoke, check-spec-version-gap, run-story-verify,
  plan-consistency-check and migrate-version. Each was diffed against the Python output on real data
  (byte-identical where the output is a file). Tests: `test-bp-yaml.js` is golden gate `bp-yaml`.
  The port found BUG-2026-12-08-migrate-verify-never-runs (fixed; migration-content gaps logged there).
  Trace and blind-spot engines ported too (`trace-stories.js`, `trace-render.js`, `blind-spots.js`,
  shared `py-compat.js`); 5 Python modules deleted. Trace runs in ~1.2 s (was ~6.3 s). The port found
  BUG-2026-12-08-blind-spots-status-parser-vacuous (open).
  Skill scripts ported too: `ste_lint.py` → `skills/simple-english/scripts/ste-lint.js`, `grid_tokens.py` →
  `skills/align-grid/scripts/grid-tokens.js` (both dependency-free; output byte-identical to the Python on
  32 lint runs, edge cases and 3 grid configs). **Tier 1 has no Python left.**
  Step 4 tests: `test_trace_stories.py` moved to `node:test`; other regression tests not yet.

- **Step 3, first slice done (branch `feat/tier1-package-slice`):** `.npmignore` now leaves out `tests/`, `scripts/test-*`,
  `scripts/golden-*`, `scripts/run-golden-suite.sh` and the MCP/OMP smoke probes (44 script files and 65 test files in git).
  `bigpowers init` links the shipped `scripts/` tree, so consumer projects stop seeing them. New golden gate `package-contents`
  (`scripts/test-package-contents.js`) packs with `--dry-run` and fails if a Tier 1 entry point, `bin/*`, the hooks or anything
  they reference is missing from the package, or if a Tier 2 test ships. Checked end to end: `npm pack` (3.3 MB), install into a
  clean project, `bigpowers init`, all 28 Tier 1 entry points run (`--help` only reaches the first lines of each), `init --remove`.
  **Finding:** the Tier 1 closure is clean. The only Tier 1 to Tier 2 edge is `land-branch.sh` calling `sync-skills.sh`, and that call
  is guarded by `[ -f scripts/sync-skills.sh ]`.
  **Not done in step 3:**
  - The render cluster (`sync-skills.sh`, `lib/sync-*`, `adapters/`, generators, validators, ~137 script files) still ships.
    `lib/install-run.js` runs `sync-skills.sh --distribute-only` for a clone without the render stamp, and `okf-post-sync` and the
    doc generators sit behind it. Drop it from the package when step 5 ports the renderer.
  - Moving the link to `.bigpowers/scripts` means rewriting `bash scripts/...` in 46 SKILL.md files, every `→ verify:` line (they
    also run in this repo, where `scripts/` is real) and the docs. It also fixes `init` refusing a project that already owns a
    `scripts/` directory. Needs its own decision and PR.
  - The "Decision needed" above (skills that call `run-verification-gates.sh`, `sync-skills.sh`, `install.sh` from a user project).

- **Step 5, slice 1 done (branch `feat/tier2-node-port`): the renderer is Node.** `scripts/lib/srp-engine.js` (with the OKF concept page
  and the Pi link rewrite), `scripts/lib/link-utils.js`, `scripts/validate-skill-yaml.js` and `scripts/check-skill-links.js` replace
  `srp-engine.py`, `srp_engine_okf.py`, `srp_engine_links.py`, `link_utils.py`, `simple_yaml.py`, `validate-skill-yaml.py` and
  `check-skill-links.py`. `sync-skills.sh` no longer sources `python-env.sh`. `py-compat.js` gained Python-exact `strip`, `splitlines`,
  `title` and the `\s` class, because they feed the rendered bytes.
  Checked: `--dry-run` JSON for all 80 skills with and without `--target pi` (160 runs) and both validators are byte-identical to the
  Python; 4,000 random Markdown strings give identical link rewrites, code-span blanking, `strip()`, `splitlines()` and `title()`; a full
  `sync-skills.sh --okf` render of 1,716 files across 17 roots matches the Python render, except the `generate-allure-report` outputs, which
  changed on purpose (its `REFERENCE.md` still held a Python copy of a script that is Node now). The Python unit tests moved to
  `tests/srp-engine.test.js` (golden gate `srp-engine-unit`, 35 tests). Golden gate `setup-no-pyyaml` and its script are deleted: the
  renderer has no PyYAML to fall back from.
  **Finding:** `okf-add-references.py` writes the `references:` list of the OKF concept pages in a different order on each run (7 to 8 of
  80 pages differ between two runs, Node render or Python render alike). Not caused by the port. Make the order deterministic when that
  script is ported.
  **Python left after slice 1:** `check-catalog-drift.py`, `okf-add-references.py`, `run-benchmark.py`, `atomic_write.py`,
  `git-argv.py` (the Node port is live; its parity harness is Python), the two Hermes hook files (Hermes runs them as Python plugins),
  the `python-env.sh` users (about 40 shell scripts), `requirements.txt`, and the two `pip install` lines in CI.

- **Step 5, slice 2 done (branch `feat/tier2-node-port-2`): the standalone Python helpers are Node.** `check-catalog-drift.js`,
  `okf-add-references.js`, `okf-index.js` (was an inline heredoc in `okf-post-sync.sh`), `run-benchmark.js` and `sync-bugs-registry.js`
  (was an inline heredoc in `sync-bugs-registry.sh`) replace `check-catalog-drift.py`, `okf-add-references.py`, `run-benchmark.py` and
  `atomic_write.py`. `okf-post-sync.sh`, `check-catalog-drift.sh`, `run-benchmark.sh` and `sync-bugs-registry.sh` no longer load
  `python-env.sh`. `py-compat.js` gained `pyRound`, a compact `json.dumps`, `repr`, and an atomic writer that fsyncs and keeps the mode.
  `test-atomic-writes.sh` became `test-atomic-writes.js`; new unit tests in `tests/okf-benchmark.test.js` (golden gate `okf-benchmark-unit`).
  Checked against the Python: check-catalog-drift on the real baseline plus a mutated catalog (additions, removals, field changes, a
  freeze-exception marker, CRLF, quotes); the 80 OKF pages, the fallback references and `index.md` byte for byte; all 8 benchmark report
  files for three skills plus `--baseline`, including two real code graders; `registry.yaml` and 127 bug bundles regenerate with no diff.
  **Two bugs found and fixed by the port:** `run-benchmark.py` raised `NameError: name 'f' is not defined` on every real run (the
  `run-benchmark` skill wrote nothing since the atomic-write change), and `okf-add-references.py` wrote the `references:` list in a
  different order each run (a Python `set`). Both have bug records.
  **Python left:** `git-argv.py` (the Node port is live; its parity harness `test-guard-git-normalize.sh` and the guard-git docs still name
  it), the two Hermes hook files (Hermes loads them as Python plugins, so they may have to stay), about 35 shell scripts that still load
  `python-env.sh` for inline `python3 -c`, `requirements.txt`, and the two `pip install` lines in CI.
  **Not mine, noted:** `build-skill-graph.sh --json` needs the MCP `graph.jsonl` (`bigpowers-mcp`), so `okf-post-sync.sh` warns and uses
  the committed `specs/skill-graph.json`. Same on a clean `main`.

- **Step 5, slice 3 done (branch `feat/tier2-node-port-3`): the git guard is Node end to end.** `scripts/lib/git-argv.py` is deleted.
  `scripts/test-guard-git-normalize.sh` became `scripts/test-guard-git-normalize.js` (same four checks a–d, golden gate
  `guard-git-normalize` now runs it with `node`). The guard-git SKILL.md, the hook comments and `extensions/omp-hooks.ts` name the Node
  file. Checked: the old shell harness and the new one both pass 33 of 33 rows; `git-argv.py` and `git-argv.js` print the same verdict
  and exit code on 45 commands (every fixture row plus quoting, env prefix, sudo, pipes); a flipped fixture row turns the new harness red.
  **Python left:** the two Hermes hook files (Hermes loads them as Python plugins, so they may have to stay), about 35 shell scripts that
  still load `python-env.sh` for inline `python3 -c`, `requirements.txt`, and the two `pip install` lines in CI.

- **Step 5, slice 4 done (branch `feat/tier2-node-port-4`): the OKF validator and four YAML readers are Node.** `scripts/validate-okf.js`
  replaces `validate-okf.sh` (now a one-line wrapper) and `lib/validate-okf-kinds.sh` (deleted; it ran about 20 `python3 -c` calls per
  bundle). `golden-suite-gates.sh`, `golden-suite-agent.sh`, `generate-adr-wiki.sh` and `tests/run-golden-migrate-version.sh` read YAML
  through `bp-yaml.js` instead of inline PyYAML. Checked: 655 mutated bundles (every key of each of the five kinds deleted, nulled,
  emptied, set to a list, string, negative, large, float, bool and object, plus nested `effort` and `fingerprint` keys and unparseable
  files) give the same lines and exit code as the Python; the real OKF directories match; `specs/adr-wiki` regenerates with no diff; the
  migrate-version gate passes 7 of 7. A side effect: `okf-bundles` no longer fails on a comma-decimal locale, because the score is
  formatted in Node, not by bash `printf`.
  **Python left:** about 20 shell scripts with an inline `python3` (`build-skill-graph`, `build-receipts`, `compile-rule-matrix`,
  `decompose-conventions`, the four `generate-*` scripts, `golden-g12`, `golden-g14`, `verify-e83`, the tombstone scripts,
  `validate-skill-catalog`, `test-ci-pipeline-contract`, `test-prod-dependency-audit`, `target-contracts.sh`), `lib/python-env.sh`, the two
  Hermes hook files, `requirements.txt`, and the two `pip install` lines in CI.

## Already done in this worktree (before this map)

- The global Claude git guard (`block-dangerous-git.sh` + `lib/`) is no longer installed. Install removes stale links and the
  settings entry. `scripts/test-install-helpers.js` passes.
- `scripts/lib/git-argv.js` (Node port of `git-argv.py`) is in place. `hooks/pre-tool-use.sh` and `hooks/pre/bash.sh` call it and
  fall back to literal patterns when Node is missing (before this change, a missing `python3` silently disabled the guard).
  Gemini-mode `deny()` now exits after printing its JSON.
  `git-argv.py` is not deleted yet. The parity test harness is still Python.
