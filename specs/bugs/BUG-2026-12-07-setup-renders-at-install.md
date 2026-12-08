---
bug_id: BUG-2026-12-07-setup-renders-at-install
status: fixed
severity: high
scope: cli / installer / packaging
title: "`bigpowers setup` re-renders every skill on the user's machine, so a published install needs Python (and bash, jq, yq) to work"
files_changed: "package.json, scripts/lib/render-stamp.js, scripts/lib/install-run.js, scripts/test-install-helpers.js, specs/SCRIPTS_LEAN_MAP_LATEST.md"
approach: "Render once at publish time: `prepack` runs sync-skills.sh --distribute-only and writes a version stamp into .bigpowers/rendered/; `postpack` removes it. setup skips the render when the stamp matches package.json and renders as before when it does not (git clones)."
risk_level: medium
commit_message: "fix(setup): render skills at publish time, not on every install"
---

# BUG-2026-12-07: setup renders skills at install time

Found while mapping the scripts value stream (`specs/SCRIPTS_LEAN_MAP_LATEST.md`).

## Problem

- **Actual:** `bigpowers setup` calls `sync-skills.sh --distribute-only` (`scripts/lib/install-run.js`),
  which runs `scripts/lib/srp-engine.py` and pipes all 80 skills through 20+ bash adapters. A user
  without `python3` cannot finish setup. The same step caused the Windows process-exhaustion hang (#138)
  and the PyYAML setup failures (BUG-2026-07-18-setup-pyyaml-missing).
- **Expected:** the published package already contains its rendered skills. Install only links them.

## Root cause

The release job (`.github/workflows/release.yml`) publishes straight from git and renders nothing.
Most render targets are committed, but `.bigpowers/rendered/antigravity`, `.hermes/`, `.zcode/` and
`.mimocode/` are gitignored, so they only existed because every install rendered them.

## Fix

1. `prepack` renders (`sync-skills.sh --distribute-only`) and writes `.bigpowers/rendered/prepacked.json`
   with the package version. npm runs `prepack` before `npm publish` (semantic-release) and `npm pack`.
2. `postpack` removes the stamp, so a maintainer's clone never looks pre-rendered.
3. `syncAndInstall()` skips the render when the stamp matches `package.json`. Without a stamp
   (git clone, `bash scripts/install.sh` from source) it renders as before.

## Verify

- `node scripts/test-install-helpers.js` — render is skipped with a matching stamp, runs without one,
  and runs with a stamp from another version.
- `npm pack --dry-run` lists `.bigpowers/rendered/prepacked.json` and the Antigravity skills.
