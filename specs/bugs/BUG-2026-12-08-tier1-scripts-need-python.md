---
bug_id: BUG-2026-12-08-tier1-scripts-need-python
status: fixed
severity: high
scope: consumer scripts / skills
title: "Skill scripts that run in a user's project call python3 + PyYAML, so a Node-only user hits failures in session-state, build-epic, verify-work, migrate-version and others"
files_changed: "scripts/lib/bp-yaml.js, scripts/test-bp-yaml.js, consumer-tier scripts listed in specs/SCRIPTS_LEAN_MAP_LATEST.md (Tier 1)"
approach: "One Node CLI (scripts/lib/bp-yaml.js, on js-yaml) for the YAML/JSON reads and writes; port each consumer script's inline python to it; port extract-story-verify.py to Node"
risk_level: medium
commit_message: "fix(scripts): run consumer-tier scripts on Node, not python3"
---

# BUG-2026-12-08: consumer-tier scripts need Python

Step 4 of `specs/SCRIPTS_LEAN_MAP_LATEST.md`.

## Problem

- **Actual:** skills run `bash scripts/*.sh` in the user's project (`bigpowers init` links `scripts/`).
  About 20 of those scripts call `python3` and need PyYAML: `bp-yaml-set` (via `yaml-tools.py`), `bp-timing`,
  `validate-specs-yaml`, `check-stale-locks`, `migrate-version`, `check-spec-version-gap`, `run-story-verify`
  and more. On a machine with only Node they fail, or `python-env.sh` warns and they misbehave.
- **Expected:** bigpowers already requires Node, so the consumer tier runs on Node alone.

## Fix

- `scripts/lib/bp-yaml.js`: `get`, `has`, `set`, `delete`, `rename`, `json`, `frontmatter`, `parse`, `validate`
  on files; `field`, `len`, `lines` on JSON from stdin. Writes are atomic (temp file + rename, #181).
- Each consumer script's inline Python moves to `bp-yaml` or a small Node snippet.

## Known differences from the PyYAML path

- `set` rewrites the file through js-yaml: comments are dropped (PyYAML did the same) and a float with no
  fractional part, such as `632.0`, is written back as `632`. The parsed values are equal.

## Verify

- `node scripts/test-bp-yaml.js`
- Each ported script's existing test or gate still passes.
