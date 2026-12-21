# Review of PR 275, round 4 — response

Two blind reviewers (A and B) read the whole change at `ad966834`, each in its own checkout. Both failed the AND-gate:

| Reviewer | Items | must-fix | should-fix | Score |
|---|---|---|---|---|
| A | 29 | 3 | 7 | 65.5% |
| B | 28 | 4 | 4 | 71.4% |

All eight verify commands passed for both. Both reviewers fuzzed the JS and TS engines against each other (300,000 and 200,000 commands) and found no disagreement. Every finding below has a parity row or a test that fails without its fix. The parity table has 307 rows, and the shell hook, the pi fallback hook and TS agree on all of them. A new fuzz of 200,000 commands over the round 4 forms also gives no disagreement.

## Fixed

| Finding | Reviewer | Fix |
|---|---|---|
| A quoted or escaped operator (`';'`, `'|'`, `$'\n'`, `\;`) split the command, so the flags after it were never read | B must-fix | A word that spells an operator is marked as data when the tokenizer emits it. Only an operator the tokenizer itself reads splits a command. |
| `"$(...)"` and `` "`...`" `` inside double quotes were not read | A, B must-fix | The tokenizer reads a substitution inside double quotes as commands too (nested ones included). |
| A quoted heredoc delimiter with a space or an operator (`<<'E O F'`, `<<'E;'`) put the tokenizer out of step (a round 3 regression) | A, B must-fix | The delimiter reader honours quotes and backslashes. |
| A global option took its value across a separator (`git -C ; git push -f`) | A must-fix | `-C`, `-c` and the other value options never take a separator as their value. |
| TS judged the protected rules against the last `git -C` anywhere in the command, the shell hooks against the session only | A should-fix, B must-fix | One rule in both engines: each git invocation is judged in the repository it runs in, the session's or the one a `cd` (at a segment start, undone at the end of a subshell) or its `-C` options move to. The shell hooks pass `GIT_GUARD_CWD`; TS uses `bashCallOptions()`. The TS-only commit check (which also ignored land mode) is gone. `scripts/test-guard-session-cwd.sh` runs five cases through the Claude hook, the pi hook and the real TS options. |
| Nested brace words (`{{gh,},}`) | A, B should-fix | Brace expansion recurses; more than 256 words is blocked. |
| A command too large for an argument (E2BIG) fell back to the literal patterns, and the segment scan was quadratic | A should-fix | The hooks pass the command on stdin. When node runs but the helper gives no verdict, the command is blocked. Segments are computed in one pass, and a 1.2 MB command takes about 0.2 s. |
| `git rebase --exec`, `git submodule foreach` and `git bisect run` were not read | A should-fix | Their commands are judged like a `bash -c` payload. A `name='several words'` value (`GIT_SSH_COMMAND=...`, `-c core.pager=...`) is read as a command too. |
| A GraphQL merge mutation on standard input (`-F query=@-` with a heredoc or a pipe) | A, B should-fix | A command that calls `gh api` is blocked when its text holds a merge mutation. |
| `land-branch.sh` classified the branch by name and merged it by name later | A should-fix | The branch is pinned to one commit at the start; the attribution scan, the tier, the ancestry check and the squash merge read that commit. A test moves the branch during the gates. |
| Without `jq` both hooks allowed everything | A should-fix | A shell command is blocked when `jq` is missing. |
| `push.default=matching` (or `upstream`) pushes `main` without naming it | B should-fix | Blocked with `-c` on a push and as a `git config` write. |
| No rows for the forms above | B should-fix | 61 new parity rows; the probe takes a `cwd` row that uses the handler's real options. |
| `parallel`, `npx -c`, `npm exec -c` | B consider | Added as runners. |
| `-c include.path`, `GIT_CONFIG_GLOBAL=<file>` load aliases from a file | A consider | Blocked (`GIT_CONFIG_GLOBAL=/dev/null` stays allowed). |
| `specs/import-boundaries.json` and `specs/tombstones.yaml` switch checks off but were low | B consider | Added to `gate-code-and-inputs`, and the comment says which spec files count. The replay of the last 40 PRs is unchanged (8 low, 3 medium, 29 high). |
| `merge-pr.sh --dry-run` exits 0 when it would wait, but the header said 0 is "would merge" | B consider | The header says so. |
| `wait-for-ci.sh` used jq `IN` (1.6+) with an empty-list fallback | B consider | Plain comparisons; a jq error counts as a failure. |

## Not changed, and why

- **Words built at run time, interpreters, script files, config written earlier** (A16, B11 in part): the hook reads text. The branch ruleset is the boundary; these stay in the known limits.
- **merge-pr.sh can see green before a slow workflow registers** (A12): the ruleset's required checks are the boundary for that. A list of required check names would repeat the ruleset in a second place.
- **A PR into an agent-made base branch is judged by that branch's policy** (B15): a later PR into `main` is judged by `main`'s policy, so `main` stays safe, as B notes.
- **Duplicated engine, string-built verdict JSON, `classify` in two files, the in-band TOO_DEEP sentinel** (A15, B28): recorded in rounds 2 and 3. The two engines are held together by the parity table and the fuzz.
- **Owner decisions** (A14): `skills/**` medium, the `land-branch` pseudo-terminal limit, the long commit subjects, case-sensitive instruction names, and the tier of other agents' rule trees are for the owner.
