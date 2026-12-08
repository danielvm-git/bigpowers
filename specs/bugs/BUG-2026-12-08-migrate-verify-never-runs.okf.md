---
okf_kind: concept
okf_version: "0.1"
type: Bug
id: "BUG-2026-12-08-migrate-verify-never-runs"
title: "migrate-version never ran a bundle's verify: commands (and crashed on v1.x upgrades); its final gate validated the bigpowers package's specs, not the project's"
category: bug
tier: extended
severity: high
status: fixed
generator: scripts/sync-bugs-registry.sh
references:
    - specs/bugs/BUG-2026-12-08-migrate-verify-never-runs.md
---

# migrate-version never ran a bundle's verify: commands (and crashed on v1.x upgrades); its final gate validated the bigpowers package's specs, not the project's

**Bug:** BUG-2026-12-08-migrate-verify-never-runs | **Severity:** high | **Status:** fixed | **Scope:** migrate-version
**Tier:** extended

See `specs/bugs/BUG-2026-12-08-migrate-verify-never-runs.md` for full investigation and fix details.
