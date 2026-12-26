# e94s04: An agent cannot reach a merge except through merge-pr.sh

<!-- story: e94s04 -->

A script is only a rule if the shortcut is closed. The hook already blocks pushes to `main`; it does not look at `gh pr merge` or the merge API. Building the rule on the existing argv classifier exposed a bypass that already existed: the tokenizer misses a command after a glued separator (BUG-2026-12-20-guard-argv-bypass-separators). It is fixed first, because the merge rule would otherwise be one `;` away from useless.

## Requirements

### MODIFIED: guard-git judges git argv
**Before:** the tokenizer splits on whitespace. `git status;git push --force`, a command on the next line, `$(git reset --hard)` and `bash -c "git reset --hard"` are allowed.
**After:** operators (`;`, `&&`, `||`, `|`, `&`, parentheses, newline, backtick) are separate tokens even when glued to a word, and `bash -c`, `sh -c`, `zsh -c` and `eval` payloads are expanded (up to three levels). All of those commands are blocked.

### ADDED

- `scripts/lib/git-argv.js` and `extensions/omp-hooks.ts` MUST deny an agent command that merges a PR: `gh pr merge` in any spelling (`--squash`, `--auto`, `--admin`, an env prefix, a path to `gh`, `-R` before or after `pr`), and `gh api` calls whose argument is a pull request merge endpoint, the branch `merges` endpoint, or a GraphQL `mergePullRequest`, `enablePullRequestAutoMerge` or `enqueuePullRequest`. The message MUST name `scripts/merge-pr.sh`.
- `gh pr merge --help` and `gh pr merge --disable-auto` MUST stay allowed, and so MUST `bash scripts/merge-pr.sh`, `gh pr view`, `gh pr checks`, `gh api` reads of a PR and quoted prose that mentions the words.
- The shell and TS verdicts MUST match on every row of `specs/verifications/fixtures/guard-git-normalize.yaml`.
- `hooks/pre-tool-use.sh` and `hooks/pre/bash.sh` MUST run the classifier for any command that contains `gh`, and their fallback when node is missing MUST block the literal `gh pr merge`.
- `scripts/land-branch.sh` MUST classify the branch (policy read from `origin/main`); for `high` it MUST require a TTY and a typed confirmation, and MUST stop when there is no TTY.

## Decisions to confirm

- In solo-git mode the human is the only reviewer, so a TTY prompt is the handoff; an agent has no TTY and stops.
- The rule blocks every `gh api` call that names a pull request merge endpoint, including a read. `gh pr view --json mergedAt` answers the same question.

## Known limits

- The hook sees the command text only. A script that calls `gh pr merge` inside (as `merge-pr.sh` does), a GraphQL query read from a file (`-F query=@file`), a `gh alias` or another host without the hook are not covered. The ruleset on `main` is the boundary.
- The guards of Cline, CodeBuddy, Codex, Hermes, Kilocode, Qwen, Trae and Windsurf, and the shared core that Cursor and Gemini use match literal substrings, not argv, and are not changed here (9 scripts, listed in the sweep file).

## Out of scope

- Blocking `git merge` locally (the push to `main` is already blocked), and the doctrine text (e94s05).

## Acceptance

```bash
node scripts/test-guard-git-normalize.js && bash scripts/test-merge-guard-hook.sh && bash scripts/test-land-branch-risk.sh && echo OK
```

## Verification Script

1. Run `node scripts/lib/git-argv.js --command 'git status;git push --force'`; it prints `block`.
2. Pipe `{"tool_name":"Bash","tool_input":{"command":"gh pr merge 1 --squash"}}` to the hook; it exits 2 and names `scripts/merge-pr.sh`.
3. Pipe `bash scripts/merge-pr.sh 1`; it exits 0.
4. Pipe `echo "gh pr merge 1"`; it exits 0.
5. Run `land-branch.sh` on a branch that edits `hooks/`, with no TTY; it refuses.
