# Audit Code: e94 / e94s04 (merge guard)

audited_range: { base: 3b33d7365fbd1da1ec34cf4db685ecfaec7e3765, head: 1550d2950044e1e085fb5672a6815d5f54818620, commits: 25 }

The last commit is the one that adds this file, the security review, the bug resolution and the status update.
Generated adapters, wiki pages and the replay file are renders and are not reviewed line by line.

**VERDICT: PASS** (4 items waived, stated below)

This is a self-review by the coding agent. No independent reviewer ran; `request-review` is the next step.

## What was executed

| Check | Command | Result |
|---|---|---|
| Shell and TS parity | `node scripts/test-guard-git-normalize.js` | 91 rows agree; 58 new rows failed before the change (68 failures) |
| Hook envelopes | `bash scripts/test-merge-guard-hook.sh` | 12 passed (8 failed before) |
| land-branch risk | `bash scripts/test-land-branch-risk.sh` | 11 passed (4 failed before) |
| Classifier | `bash scripts/test-classify-pr-risk.sh` | 45 passed |
| Mutation run | 18 mutations of the classifier, the TS mirror, both hooks and land-branch | 18 killed, 0 survived, after two tests were strengthened |
| Compliance, gates, drift, strict traceability | | run after this commit; result in the summary |

### Mutation run

The first run killed 16 of 18. The two survivors (no TTY check, an unknown tier read as low) were real test gaps: a
confirmation piped to the script, and a classifier that gives no verdict. Adding the tests exposed two flaws in the tests
themselves: the TTY cases used `script(1)`, which injects control characters on macOS (replaced by a controlled
pseudo-terminal that types when the prompt appears), and the no-verdict case used a directory name that collided with
the tool directory, so its repository never existed and the case passed by accident. Both are fixed and the case now
asserts the refusal message; the mutation dies.

## Supply Chain & Security

- PASS No new dependency.
- PASS No secret in the diff (the `sk-` pattern only matches the file name `risk-classifier.md`); no AI attribution footer; every subject is a Conventional Commit of 72 characters or fewer.
- PASS Nothing from a command string reaches a shell: the classifier tokenizes text and decides; payload expansion is bounded to three levels.
- PASS Fail closed: no node, no verdict, an unknown tier, no policy on the base and no terminal all stop `land-branch`; the hooks fall back to the literal `gh pr merge` when node is missing.
- PASS Security review: `specs/security/REVIEW.md`.

## Scope and style

- PASS Scope: the argv classifier, its TS mirror, the two shell hooks, `land-branch.sh`, the classifier's policy path, tests and fixtures. No doctrine change (e94s05).
- PASS New functions are 20 lines or fewer; `git-argv.js` has two older 21-line functions that were not touched.
- PASS The failing tests were committed first (68 parity failures, 8 hook failures, 4 land failures, 1 classifier failure).
- PASS F.I.R.S.T: independent (temporary repositories), repeatable, self-validating, timely.

## Found while building

- **BUG-2026-12-20-guard-argv-bypass-separators: fixed here.** `git status;git push --force`, `$(...)`, backticks, newlines and `bash -c` bypassed the guard. It was a pre-existing hole, and the merge rule would have been one `;` from useless without it.
- **pi/OMP fallback never ran the normalizer.** It looked in `hooks/scripts/lib` instead of `scripts/lib`. Fixed in the same commit.
- **The installed hook false-blocks its own text.** The global hook (2.99.1) matches the words `git commit` inside any command, including a quoted example, and blocked two commands of mine. The new classifier judges argv and does not; the legacy text checks in the hook remain and are not changed here.
- **A pre-existing invalid JSON reason** in the pi fallback (`%q` printed backslashes). Fixed with `%s`.

## Waived items

1. The guards of Cline, CodeBuddy, Codex, Hermes, Kilocode, Qwen, Trae and Windsurf, and the shared core that Cursor and Gemini use match literal substrings and are not changed; they are named in the spec under "Known limits" and in the sweep file (9 scripts).
2. `bash -c "$VAR"`, a GraphQL query read from a file, `gh alias` and a script that calls `gh pr merge` inside are invisible to a command-text guard. The ruleset on `main` is the boundary.
3. `git-argv.js` still has two 21-line functions from before this work.
4. The guard is installed per user; the new rules reach this machine only after the next release.

## CONVENTIONS.md compliance

- PASS Output under `specs/`, scripts under `scripts/`, no `gh issue create`, no direct GitHub REST call in the new code.
- PASS Story tags `# story: e94s04` are in the new scripts and tests; the fixture keeps its older tag.

## Next

`request-review`, then e94s05 (doctrine and the golden gate). This PR changes the hooks, so the human merges it.
