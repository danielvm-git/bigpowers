# Review of PR 275, round 1 — response

Two blind reviewers (A and B) each read the whole change. Both failed the AND-gate:

| Reviewer | Items | must-fix | should-fix | Score |
|---|---|---|---|---|
| A | 52 | 4 | 7 | 79% |
| B | 42 | 3 | 4 | 83% |

Every must-fix was reproduced before it was fixed. This page records what was done with each finding.

## Fixed

| Finding | Reviewer | Fix | Test |
|---|---|---|---|
| The tokenizer had no escape handling: `\gh pr merge`, `g\h`, `$'merge'`, escaped nested `bash -c`, `bash -c -- "..."` | A, B | backslash, double-quote and `$'...'` rules as in bash; `--` skipped before the payload; the TS mirror matches | 13 fixture rows, which include the piped-shell and here-string forms |
| The hooks' fast path skipped the classifier for `g\h`, `g""h`, `g$'h'` (found by the parity test while fixing the above) | found here | the fast path looks at the command with quotes, backslashes and `$` removed | hook probes and the parity rows |
| `--help` and `--disable-auto` exempted a merge anywhere in the arguments | A | they count only in flag position, not as the value of `--body`, `-b`, `-t`, `--subject` | 4 rows |
| Force push through `-uf`, `-fu`, `-vf`, `HEAD:+main`; a lease excused a bare force; `git branch -Df`, `-fD`, `-d -f`; `git checkout -fb`; `git restore -W` | A, B | combined short flags and `+` refspecs, same logic as `git clean`; a lease no longer overrides a bare force | 12 block rows, 11 allow rows |
| A shell reading from a pipe or a here-string (`... \| bash`, `bash <<< "..."`) | A | payloads of piped shells and here-strings are expanded | rows in the 13 above |
| The guard engine, the scripts CI runs and the inputs of the checks were medium or low | A, B | `scripts/**`, `tests/**`, `specs/verifications/features|steps|fixtures` are high | 12 classifier assertions |
| The ignore list matched whole trees, so a stray `.cursor/rules/foo.sh` or `.pi/extensions/x.ts` was low | A | exact shapes; `scripts/test-generated-trees-owned.sh` checks every ignored file belongs to a skill (sync never deletes) | self-test and a real run; a new golden gate entry |
| Implementing files lacked the `e94s04` tag | B | tags added | strict traceability |
| `land-branch.sh` judged a possibly stale or moved local base | A, B | fetch the base first and use it for both the range and the policy | existing land tests |
| Failing check names were printed raw | A | control characters removed | a test that fails without the fix |
| `land-branch.sh` can be satisfied by a process that opens a pseudo-terminal | A, B | documented as a barrier against tool-driven shells, in the script, the reference page and the review notes | n/a |

## Not changed, and why

- **Commit subjects over 72 characters (A: 14, B: 13).** They are already pushed; fixing them means rewriting published history with a force push, which the guard forbids on purpose. The PR is squash-merged, so the single commit on `main` has the 63-character PR title.
- **`extensions/omp-hooks.ts` is 717 lines and duplicates the engine.** The extension is loaded by a host whose module loading I could not verify here, and splitting it risks breaking the host. The duplication is guarded by the 131-row parity table. Recorded as a follow-up.
- **Unquoted words and heredoc bodies that spell a merge are blocked.** A guard that reads text cannot tell a command from data; this is the safe direction and is now stated in the reference page.
- **`skills/**` stays medium.** Skill text is agent instruction, and the compliance gates check its structure, not its meaning. Gate skills are high; moving all skills to high would leave the agent almost nothing to merge in a skills repository. Whether that trade is right is the owner's decision, recorded in the ADR as an open question.
- **Pin `--repo` in `merge-pr.sh` for fork checkouts, and a settle delay for late-registering checks.** Both are real but narrow; the ruleset on `main` is the control for them. Listed as follow-ups.
- **`hub pr merge` and direct ref updates through `gh api`.** Documented as out of reach of a text guard.

## Second round

Both reviewers run again on the fixed branch; see the AND-gate result in the PR.
