---
bug_id: BUG-2026-12-21-skill-effort-not-host-values
status: fixed
severity: low
scope: skills / frontmatter
title: "All 80 skills set effort: standard or light, which are not Claude Code effort values (low, medium, high, xhigh, max), so the field Claude Code acts on carries bigpowers' own tiers"
files_changed: "skills/*/SKILL.md, scripts/validate-skill-yaml.js, scripts/lib/{skill-common.sh,srp-engine.js,okf-index.js,check-catalog-drift.js}, scripts/tombstone-skill.sh, tests/test-skill-frontmatter-strict.sh, docs/references/context-engineering.md"
approach: "Per ADR-0009: move the tier to metadata.bigpowers-effort and project host values in rendered copies (e91s03)"
risk_level: low
commit_message: "fix(skills): project host effort values instead of bigpowers tiers"
---

# BUG-2026-12-21: skill `effort:` uses bigpowers tiers, not host values

Found while writing ADR-0009 (e91s02).

## Problem

- **Actual:** `effort: standard` in 76 skills and `effort: light` in 4.
- **Expected:** Claude Code reads `effort` from SKILL.md frontmatter and accepts only `low`, `medium`, `high`,
  `xhigh` and `max` ([code.claude.com/docs/en/skills](https://code.claude.com/docs/en/skills), read 2026-12-21).
- **Effect:** the per-skill effort hint does nothing useful in Claude Code, and the key collides with a host field.

## Fix

ADR-0009: move the tier to `metadata.bigpowers-effort`; adapters project the host value
(`light` → `low`, `standard` → `medium`, `deep` → `high`) in rendered copies. Scheduled with e91s03, which
waits for e56.

## Verify

- `! grep -qE '^effort: (standard|light)$' skills/*/SKILL.md`

## Resolution (2026-12-23)

The `effort` half of ADR-0009 shipped ahead of e91s03: the tier is now `metadata.bigpowers-effort`, and no
source skill has a top-level `effort:`. Nothing projects a host value, so Claude Code keeps the session's
effort, which is what it did with the invalid values. `validate-skill-yaml.js` (R6) rejects a non-host value.
`model:` and `phase:` still move with e91s03.
