# Audit Code: BUG-2026-12-20-generated-path-guard-absolute

audited_range: { base: e1467bd5c8f9c36e7121913e85d06bd13acbefbc, head: ce8c4fe627ba5d7c2594d609f34ad2b440fab5b0, commits: 3 }

The third commit is the one that adds this file, the security review and the state update.
Generated adapters are renders of `skills/guard-git/` and are not reviewed line by line.

**VERDICT: PASS** (2 items waived, stated below)

This is a self-review by the coding agent. No independent reviewer ran.

## Correctness

Run against the hook, beyond the 18 cases in `scripts/test-generated-path-hook.sh`:

| Path | Result |
|---|---|
| `skills/../.cursor/rules/x.mdc` | denied |
| `../.cursor/rules/x.mdc` from `skills/` | denied |
| name with spaces and glob characters | denied |
| checkout reached through a symlink | denied |
| session cwd missing or relative, ordinary file | allowed, no hang |
| `.pi/package.json` (hand-written) | allowed |

## Checklist

- PASS Supply chain: no new dependency, no secret in the diff.
- PASS Scope: hook, its test, the documented matcher, bug records.
- PASS Tests: the regression test was red (9 of 18 failing) before the fix, and is in its own commit.
- PASS Conventions: Conventional Commits, no AI attribution, generated files written by `sync-skills.sh`.
- PASS Style: the new function has one job, 15 lines; the hook is 235 lines.

## Waived

1. A path with `..` after a folder that does not exist is not normalized. The edit tools send resolved paths.
2. The OMP extension has no file-edit rule. Recorded in the bug file; not part of this fix.
