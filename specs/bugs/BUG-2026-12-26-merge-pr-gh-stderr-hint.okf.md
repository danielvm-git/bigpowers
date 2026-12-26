---
okf_kind: concept
okf_version: "0.1"
type: Bug
id: "BUG-2026-12-26-merge-pr-gh-stderr-hint"
title: "merge-pr.sh dies with a jq parse error under gh >= 2.105 because the agent hint on stderr is folded into the JSON it reads"
category: bug
tier: extended
severity: high
status: resolved
generator: scripts/sync-bugs-registry.sh
references:
    - specs/bugs/BUG-2026-12-26-merge-pr-gh-stderr-hint.md
---

# merge-pr.sh dies with a jq parse error under gh >= 2.105 because the agent hint on stderr is folded into the JSON it reads

**Bug:** BUG-2026-12-26-merge-pr-gh-stderr-hint | **Severity:** high | **Status:** resolved | **Scope:** release gate
**Tier:** extended

See `specs/bugs/BUG-2026-12-26-merge-pr-gh-stderr-hint.md` for full investigation and fix details.
