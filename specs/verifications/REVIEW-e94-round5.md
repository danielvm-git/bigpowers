# Review of PR 275, round 5 — outcome and owner decisions

Two blind reviewers (A and B) read the whole change at `6318ed1a`. Both failed the AND-gate, and round 5 was the last round
the review cap allows (5/5):

| Reviewer | Items | must-fix | should-fix | Score |
|---|---|---|---|---|
| A | 32 | 4 | 4 | 75.0% |
| B | 24 | 2 | 3 | 79.2% |

All eight verify commands passed for both. The JS and TS engines agreed on every fuzzed command (30,000 and 200,000).

## Why the loop stopped here

Every round closed the classes it was shown, and the next round found new shell spellings of the same kind (scores
70/61, 72/64, 66/71, 75/79). A guard that reads command text cannot be complete against an adversarial reviewer. The
owner therefore decided not to run more rounds and to narrow what the hook promises.

## Owner decisions

1. **The hook is a best-effort barrier** against accidental risky git and gh commands, not a complete defense against
   adversarial spellings. The boundary is the ruleset of `main` with required status checks. `docs/references/merge-by-risk.md`,
   the ADR and `skills/guard-git/SKILL.md` say so, and the known limits list the round 5 classes.
2. **`skills/**` is high.** Skill text is what the agent executes.
3. **The doctrine is high:** `docs/PRINCIPLES.md`, `docs/references/**`, `specs/adr/**`, `constitution.md`,
   `CONVENTIONS.md`.
4. **Instruction file names match in any case** (a rule option `ignore_case: true`, validated as a boolean).
5. **The `land-branch.sh` pseudo-terminal limit is accepted**: the ruleset is the boundary.
6. **The long commit subjects stay**: rewriting them needs a force push, and the squash merge replaces them.

The replay of the last 40 merged PRs is now 7 low, 2 medium and 31 high (the agent would merge 9). PR 273 moved to
high (doctrine) and PR 248 to high (skills).

## Round 5 findings, filed as open bugs (fix-or-log)

| Finding | Reviewer | Bug |
|---|---|---|
| A redirect word before the subcommand hides it | B must-fix | `BUG-2026-12-21-guard-redirect-word-hides-subcommand` |
| The `&` or `|` inside a redirect splits the command | B must-fix | `BUG-2026-12-21-guard-redirect-ampersand-splits` |
| Nested quotes inside `"$(...)"` | A must-fix | `BUG-2026-12-21-guard-substitution-quote-drift` |
| Quotes inside `"${...}"` | A must-fix | `BUG-2026-12-21-guard-parameter-expansion-quotes` |
| A branch switch earlier in the command | A must-fix | `BUG-2026-12-21-guard-branch-switch-in-command` |
| `pushd`, `cd -P`, `cd --`, `{ cd; }`, `GIT_DIR=`, `--git-dir` | A must-fix, B should-fix | `BUG-2026-12-21-guard-directory-change-forms` |
| Command values of `git config` writes | A should-fix | `BUG-2026-12-21-guard-config-command-values` |
| `difftool -x`, `filter-branch`, `send-pack`, `subtree push` | A, B should-fix | `BUG-2026-12-21-guard-git-runner-commands` |
| A JSON `\u` escape in a GraphQL body | B should-fix | `BUG-2026-12-21-guard-graphql-json-escape` |
| The TS handler does not catch an engine error | A should-fix | `BUG-2026-12-21-omp-guard-handler-throws` |
| A quoted heredoc that only feeds a message is judged as commands | A should-fix | `BUG-2026-12-21-guard-heredoc-body-false-positive` |

## Considered, not filed

`gh alias set`, `curl` to the merge endpoint, other GraphQL mutations that write refs, other destructive git commands
(`stash clear`, `reflog expire`, `update-ref -d`), the pi hook ignoring a payload `cwd`, `TOO_DEEP` reused for brace explosion, and the duplicated engine.
They are consider items or already recorded limits; the ruleset covers the remote.
