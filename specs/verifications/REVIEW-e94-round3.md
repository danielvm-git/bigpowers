# Review of PR 275, round 3 — response

Two blind reviewers (A and B) read the whole change at `33ae9fd1`, each in its own checkout. Both failed the AND-gate:

| Reviewer | Items | must-fix | should-fix | Score |
|---|---|---|---|---|
| A | 29 | 3 | 5 | 72.4% |
| B | 28 | 7 | 3 | 64.3% |

All seven verify commands passed for both. Every finding was first added as a failing row or test (`6d6978f2`, 54 parity rows and 8 checks) and then fixed (`d6490606`). The parity table has 246 rows, and the shell hook, the pi fallback hook and TS agree on all of them.

## What changed in approach

The earlier rounds patched spellings one at a time. This round closes the classes behind them:

- **The hooks skip the helper only for plain words.** A command with any quote, escape, `$`, glob, brace, operator or newline, or with `git` or `gh` in any case, goes to the helper. Before, the shortcut listed the characters that can spell a word, and every round found one more.
- **The protected-branch rules moved into the engine.** They read the push target from the argv of every `git push` and get the current branch from the hook, so `HEAD` from `main`, `heads/main`, `--all`, a glob and `git -C . commit` on `main` are judged as git judges them. The text check that blocked `git log main; git push origin feat` now runs only when node is missing.
- **The tokenizer follows more of the shell's rules:** comments, heredoc bodies (tokenized on their own, so their quotes cannot hide later lines), `\u` and `\U`, and empty brace words.

## Fixed

| Finding | Reviewer | Fix |
|---|---|---|
| `g''h`, `"g"h`, `g"h"`, `gi''t` passed the fast path | A, B | the fast path is an allowlist of plain characters |
| `GH`, `Gh`, `GIT`, `Git` run gh and git on macOS | A, B | program names match in any case, and through a glob (`g[h]`) |
| `--har`, `--forc`, `--discard`, `--del`, `--mirro` | A | a long option matches the prefixes git accepts (4 characters or more) |
| An apostrophe in a comment or a heredoc body hid the next lines | B | comments are dropped; heredoc bodies are tokenized on their own |
| `$'\u0067h'`, `$'\U00000067'` | B | `\u` and `\U` are decoded |
| `{gh,}` | A | empty brace words are dropped, as bash does |
| `GIT_CONFIG_COUNT`/`KEY_n`/`VALUE_n` and `GIT_CONFIG_PARAMETERS` aliases | B | any such assignment is blocked |
| `HEAD:heads/main`, `--all`, a glob refspec, `-c remote.*.push`, `-c remote.*.mirror`, `git config remote.*.push`, `HEAD` or `@` or a bare push from `main`, `git -C . commit` on `main` | A, B | the protected rules read the argv and the current branch (JS, TS, both shell hooks) |
| A piped shell after `sudo`, `env`, `timeout`; `xargs bash -c`; `bash <(...)`, `bash < <(...)`; `env -vS` | A, B | wrappers before the shell, redirects and process substitutions, grouped `-S` |
| `watch`, `su`, `flock`, `tmux`, `ssh`, `pwsh` | A, B | read as command runners: their arguments are one command |
| `specs/verifications/waivers.yaml` was low, though a waiver removes a compliance step from the score | B | high, with the other check inputs |
| `CLAUDE.local.md`, `.pi/SYSTEM.md`, `.pi/APPEND_SYSTEM.md`, `.agents/**`, `.pi/skills/evil.md` were low | A, B | high; the pi ignore shape is `.pi/skills/*/**` |
| `RISK_ENGINE_FILES` missed `scripts/lib/land-branch-push.sh` | A | added, and a test checks that every file the merge scripts source is in the list |
| `git log main; git push origin feat/x` was blocked (false positive) | A | the push target comes from the argv |
| `git restore --staged .` was blocked (false positive) | B | allowed when only the index is restored |

The replay of the last 40 merged PRs is unchanged, PR by PR: 8 low, 3 medium, 29 high.

## Not changed, and why

- **Words built at run time** (`xargs` arguments read from a pipe, variables, `$(...)`, `base64 -d | bash`, interpreters) and a glob that matches only through the file system. Listed in the known limits; the ruleset on `main` is the boundary.
- **`risk_engine_differs` trusts an engine run from another checkout of the same repository** (A, consider). The check is for honest bugs in a PR's own copy, as its comment says.
- **`gh api repos/o/r/pulls/1/merge` as a GET is blocked** (B, consider). Telling GET from PUT needs the method and field flags; the false positive is the safe direction.
- **Instruction file names in other case (`claude.md`)** (B, consider). The policy globs are case-sensitive; a case-insensitive match needs a classifier change that every rule would share. Left as a follow-up.
- **Verdict JSON built from strings in `merge-pr.sh` and `land-branch.sh`; the duplicated engines** (A, B, consider). Unchanged; the parity table holds the copies together.
- The owner's open questions (`skills/**` medium, the `land-branch` pseudo-terminal limit, long commit subjects) are unchanged.

## Fourth round

Both reviewers run again on the fixed branch.
