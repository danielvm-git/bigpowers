---
okf_kind: concept
okf_version: "0.1"
type: Bug
id: "BUG-2026-12-21-guard-redirect-ampersand-splits"
title: "The & or | inside a redirect (2>&1, >&2, &>, >|) is read as a command separator"
category: bug
tier: extended
severity: high
status: fixed
generator: scripts/sync-bugs-registry.sh
references:
    - specs/bugs/BUG-2026-12-21-guard-redirect-ampersand-splits.md
---

# The & or | inside a redirect (2>&1, >&2, &>, >|) is read as a command separator

**Bug:** BUG-2026-12-21-guard-redirect-ampersand-splits | **Severity:** high | **Status:** fixed | **Scope:** guard-git hook
**Tier:** extended

See `specs/bugs/BUG-2026-12-21-guard-redirect-ampersand-splits.md` for full investigation and fix details.
