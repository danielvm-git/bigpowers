---
okf_kind: concept
okf_version: "0.1"
type: Bug
id: "BUG-2026-12-21-guard-heredoc-body-false-positive"
title: "A quoted heredoc body is judged as commands even when it only feeds a commit or PR message"
category: bug
tier: extended
severity: low
status: fixed
generator: scripts/sync-bugs-registry.sh
references:
    - specs/bugs/BUG-2026-12-21-guard-heredoc-body-false-positive.md
---

# A quoted heredoc body is judged as commands even when it only feeds a commit or PR message

**Bug:** BUG-2026-12-21-guard-heredoc-body-false-positive | **Severity:** low | **Status:** fixed | **Scope:** guard-git hook
**Tier:** extended

See `specs/bugs/BUG-2026-12-21-guard-heredoc-body-false-positive.md` for full investigation and fix details.
