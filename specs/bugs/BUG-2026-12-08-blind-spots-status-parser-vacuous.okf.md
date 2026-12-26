---
okf_kind: concept
okf_version: "0.1"
type: Bug
id: "BUG-2026-12-08-blind-spots-status-parser-vacuous"
title: "check-blind-spots never reads story status, so 4 of its 7 checks (verify-gap, test-gap, epic-orphan, bootstrap-testless) can never fire"
category: bug
tier: extended
severity: medium
status: fixed
generator: scripts/sync-bugs-registry.sh
references:
    - specs/bugs/BUG-2026-12-08-blind-spots-status-parser-vacuous.md
---

# check-blind-spots never reads story status, so 4 of its 7 checks (verify-gap, test-gap, epic-orphan, bootstrap-testless) can never fire

**Bug:** BUG-2026-12-08-blind-spots-status-parser-vacuous | **Severity:** medium | **Status:** fixed | **Scope:** check-blind-spots
**Tier:** extended

See `specs/bugs/BUG-2026-12-08-blind-spots-status-parser-vacuous.md` for full investigation and fix details.
