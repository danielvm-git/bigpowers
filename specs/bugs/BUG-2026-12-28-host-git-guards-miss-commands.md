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

Story e95s01. Every host guard (codex, codebuddy, qwen, trae, windsurf, hermes shell, cline and kilocode
plugins) now calls `scripts/lib/git-argv.js`, the judge `hooks/pre-tool-use.sh` uses. Each keeps its own
payload and block format. When node or the judge is missing the guard blocks and says why. A template
copied into a project finds the judge through `BIGPOWERS_GIT_ARGV`, `BIGPOWERS_ROOT`, the checkout above it,
or the `bigpowers` command on `PATH`.

`scripts/test-host-guard-parity.sh` runs 16 shared fixtures through the Claude hook and each guard
(162 checks), plus copies outside the repository, an unreachable judge and a missing node.

## Not changed

- The Hermes plugin `guard-git-plugin.py` only prints a warning and never blocks. Its contract for
  blocking is not documented here, so it is not covered. The Hermes shell hook is.
- The Claude hook's Conventional Commits check is separate from the judge and is not in the fixtures.

## Verify

- `bash scripts/test-host-guard-parity.sh`
- `node scripts/test-guard-git-normalize.js`
