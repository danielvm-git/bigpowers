---
bug_id: BUG-2026-12-20-guard-argv-bypass-separators
status: resolved
severity: high
scope: guard-git hook
title: The git argv guard misses a destructive command after a glued separator, a newline, a substitution or inside bash -c
---

# BUG-2026-12-20-guard-argv-bypass-separators

## Problem

**Actual:** `scripts/lib/git-argv.js`, its TypeScript mirror and the three hooks that use them allow these commands:

| Command | Verdict today |
|---|---|
| `git status; git push --force` | allow |
| `git status;git push --force` | allow |
| `echo ok;git reset --hard` | allow |
| `git status` newline `git push --force` | allow |
| `x=$(git reset --hard)` | allow |
| ``bash -c "git reset --hard"`` | allow |
| `git add . && git push --force` | block |

**Expected:** every one of them is blocked. The guard judges argv, so where the command sits must not matter.

**Reproduce:** `node scripts/lib/git-argv.js --command 'git status;git push --force'` prints `allow`; the hook exits 0.

**History:** novel. Related to BUG-2026-11-03-guard-git-flag-normalize (#184), which fixed flag order but kept a whitespace-only tokenizer.
**Security impact:** MEDIUM. The guard is a barrier against destructive agent commands and against a prompt-injected agent; one `;` defeats it. No external exploit path.

## Root Cause Analysis

The tokenizer splits on whitespace only, so `status;` is one word. Command separators are recognised only as stand-alone tokens (`&&` with spaces), a newline is swallowed as whitespace, and `$(`, a backtick or a quoted `bash -c` payload hides the inner `git`. The scan of a git invocation then reads the next command's words as arguments of the first one. Risk level: Medium (one shared tokenizer, three consumers).

## TDD Fix Plan

1. **RED**: fixture rows in `specs/verifications/fixtures/guard-git-normalize.yaml` for each command above (block), plus quoted prose that must stay allowed
   **GREEN**: the tokenizer emits operators (`;`, `&&`, `||`, `|`, `&`, `(`, `)`, newline, backtick) as separate tokens even when glued to a word; the scan expands `bash -c`, `sh -c`, `zsh -c` and `eval` payloads (depth 3); the TS mirror does the same
   **verify**: `node scripts/test-guard-git-normalize.js`

## Acceptance Criteria

- [x] All seven commands above are blocked by the shell hook and the TS extension, with the same verdict
- [x] A quoted message that mentions a destructive command is still allowed
- [x] The 33 existing fixture rows keep their verdicts

## Resolution

**Fixed:** 2026-12-20
**Root cause confirmed:** the tokenizer split on whitespace only, so a separator glued to a word, a newline, a substitution or a quoted `bash -c` payload hid the next command.
**Fix applied:** operators and newlines are separate tokens even when glued; `bash -c`, `sh -c`, `zsh -c` and `eval` payloads are expanded to three levels; the TS mirror does the same. Also fixed here: the pi/OMP fallback looked for the normalizer one directory too high and never ran it.
**Hardening added:** 58 new rows in `specs/verifications/fixtures/guard-git-normalize.yaml` judged by the shell hook and the TS extension (91 rows, all agree); 11 of them are the bypass above. An 18-mutation run on the classifier, the TS mirror, the hooks and land-branch killed all 18.
**Generalize sweep:** 9 other guard scripts (Cline, CodeBuddy, Codex, Hermes, Kilocode, Qwen, Trae and Windsurf, and the shared core that Cursor and Gemini use) still match literal substrings and do not use the argv classifier. They are listed in the story spec under "Known limits" and tracked in the sweep file, not changed here.
**Evidence:** `node scripts/test-guard-git-normalize.js` (4 passed, 91 rows); full gates after this commit.
**Commit:** `fix(hooks): judge commands split at glued operators and block PR merges outside merge-pr.sh`
