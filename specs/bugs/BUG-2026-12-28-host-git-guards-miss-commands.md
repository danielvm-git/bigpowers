---
bug_id: BUG-2026-12-28-host-git-guards-miss-commands
status: fixed
severity: high
scope: git guard
title: "Git guards of other hosts let destructive commands through and block harmless ones"
risk_level: high
---

# BUG-2026-12-28-host-git-guards-miss-commands

## Problem

Only `hooks/pre-tool-use.sh` judges the parsed command. The guards shipped for other hosts and the shared core `skills/guard-git/scripts/lib/git-guardrails-core.sh` match raw text. PR 275 recorded this as a known limit.

Reproduced on 2026-12-28 at 5103b4da:

| Command | codex, codebuddy, qwen, trae, windsurf | shared core (`block-dangerous-git.sh`) | Claude guard |
|---|---|---|---|
| `git reset  --hard` (two spaces) | allowed | allowed | blocked |
| `git push origin main --force` | allowed | allowed | blocked |
| `echo "never run git reset --hard"` | blocked | blocked | allowed |

The cline and kilocode plugins and the hermes hooks use the same kind of literal pattern (read in source, not run).

## Fix

Story e95s01.

## Verify

- `bash scripts/test-host-guard-parity.sh` (to be written by e95s01)
