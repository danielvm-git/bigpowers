# Review of PR 275, round 2 — response

Two blind reviewers (A and B) read the whole change at `75c5c504`, each in its own checkout. Both failed the AND-gate:

| Reviewer | Items | must-fix | should-fix | Score |
|---|---|---|---|---|
| A | 27 | 2 | 6 | 70.4% |
| B | 31 | 7 | 5 | 61.3% |

All seven verify commands passed for both reviewers once `node_modules` was installed in their fresh checkout. Every bypass the reviewers reported was first added as a failing row or test (`5d6fe407`, `17dd4656`) and then fixed. This page records what was done with each finding.

## Fixed

| Finding | Reviewer | Fix | Test |
|---|---|---|---|
| The hooks' fast path skipped the helper for `$'\x67h'`, `$'\147\150'`, `g$'\x68'` and `g\<newline>h`; TS blocked them | A, B | a command that contains a backslash or `$` always goes to the helper | 7 parity rows |
| `$"..."` locale strings were read as `$name` | B | `$"` opens a double-quoted string (JS and TS) | 3 rows |
| A here-string glued to its text (`bash <<<'...'`, `bash<<<'...'`) | B | `<<<` is a token of its own; `. /dev/stdin` and `source /dev/stdin` read here-strings and pipes | 5 rows |
| An unknown git global option (`--no-advice`, `--attr-source=`) was read as the subcommand | B | every leading `-` token is skipped as a global option | 3 rows |
| `git -c alias.x=... x` runs any command | A, B | `-c alias.*` (any case, also glued and `--config-env`) and a `git config alias.*` write are blocked; a read is allowed | 7 rows |
| The GraphQL `mergeBranch` mutation | A, B | added to the mutation list | 1 row |
| `-sb --help`, `-st --help`, `-dF --help`, `-sA --help` used the exemption | A | a short-flag group whose last letter takes a value reads the next word as the value | 6 rows |
| A push to `main` after another command (`true; git push origin main`), and TS allowed `HEAD:refs/heads/main` | B | the protected target is read from the argv of every `git push` (JS and TS), outside land mode; the pi fallback gets it too | 5 rows |
| Merge endpoint spellings: `#fragment`, `//`, `/./`, `%6D`, upper case | A, B | the path is decoded, lowered, and its empty, dot and query parts dropped before matching | 7 rows |
| Payloads nested deeper than the limit were allowed | B | a payload left at the limit blocks the command | 2 rows |
| Brace words, `env -S`, `fish -c`, `script -c` | A | one level of brace expansion; `env -S` and more shells are expanded; the reference no longer claims "any spelling" | 5 rows |
| `checkout -- ./`, `:/`, `'*'`; `restore :/`, `./`; `switch -f`, `--discard-changes`; `push --mirror` | A, B | whole-tree pathspecs, `switch -f` and `--mirror` are blocked | 10 rows |
| The pi fallback hook was not in the parity run | B | the parity test also runs it on every feature-branch row (190 rows) | check (e) |
| Nested `CLAUDE.md`, `AGENTS.md`, `GEMINI.md` and stray files in `.cursor/`, `.gemini/` were low | A, B | high at any depth | 9 classifier assertions |
| `.gemini/extensions/bigpowers/commands/**` was ignored whole; `.pi/skills/<skill>/<any>` was "owned" by skill name | A, B | the Gemini shapes are exact (`commands/prompts/*.md`, `skills/*/SKILL.md`); a pi render needs its source file under `skills/` | 2 assertions, self-test case |
| The classifier engine ran from the PR's working tree | A, B | `scripts/lib/land-risk-engine.sh`: when the merge scripts run from the repository being merged and differ from the base, the tier is high (`engine_differs`), in `merge-pr.sh` and `land-branch.sh` | 3 merge-pr cases |
| The site's `package.json` and lock file were medium although CI builds and deploys the site | A | supply chain, high | 2 assertions |

After the fixes the replay of the last 40 merged PRs is unchanged, PR by PR: 8 low, 3 medium, 29 high.

## Not changed, and why

- **Interpreters and words built at run time** (`python -c`, `perl -e`, `node -e`, `base64 -d | bash`, `X=merge; gh pr $X`, `g${x}h`, `$(printf ...)`, GraphQL from a file). A text guard cannot evaluate them. They are listed in the reference page's known limits, and the ruleset on `main` is the boundary.
- **The file list is not pinned to the head SHA; "one check passed" does not name the gate workflow** (A, consider). `--match-head-commit` and the head re-read close the window; the ruleset is the control for a skipped gate.
- **`git push --delete <feature>` and `git stash clear`** (A, consider). They lose work only on a feature branch or a stash; they predate this epic's rules and are left as they were.
- **When node is missing, the hooks fall back to literal patterns** (B, consider). Blocking every git command without node would stop all work on such a machine; the fallback is the existing, documented behaviour.
- **Duplicated code** (`git-argv.js` and the TS mirror; `classify_git_argv` in both shell hooks; the tier normalizing in `merge-pr.sh` and `land-branch.sh`). Kept for the reasons in round 1; the parity table, now 192 rows on three hooks, holds the copies together.
- **`skills/**` stays medium** (B notes `skills/*/scripts/**` ships executable code). This is the owner's open question, recorded in the ADR.
- **Commit subjects over 72 characters** and the **`land-branch` pseudo-terminal limit** are unchanged from round 1.

## Third round

Both reviewers run again on the fixed branch.
