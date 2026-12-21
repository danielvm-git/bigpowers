---
okf_kind: concept
okf_version: "0.1"
type: Bug
id: "BUG-2026-12-20-guard-argv-bypass-separators"
title: "The git argv guard misses a destructive command after a glued separator, a newline, a substitution or inside bash -c"
category: bug
tier: extended
severity: high
status: resolved
generator: scripts/sync-bugs-registry.sh
references:
    - specs/bugs/BUG-2026-12-20-guard-argv-bypass-separators.md
---

# The git argv guard misses a destructive command after a glued separator, a newline, a substitution or inside bash -c

**Bug:** BUG-2026-12-20-guard-argv-bypass-separators | **Severity:** high | **Status:** resolved | **Scope:** guard-git hook
**Tier:** extended

See `specs/bugs/BUG-2026-12-20-guard-argv-bypass-separators.md` for full investigation and fix details.
