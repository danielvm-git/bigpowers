# e94s04: An agent cannot reach a merge except through merge-pr.sh

<!-- story: e94s04 -->

A script is only a rule if the shortcut is closed. The hook already blocks pushes to `main`; it does not look at `gh pr merge` or the merge API.

## Requirements

### MODIFIED: guard-git blocks direct pushes and commits to protected branches
**Before:** an agent can run `gh pr merge` or call the merge endpoint with no check.
**After:** `hooks/pre-tool-use.sh` and `extensions/omp-hooks.ts` deny an agent command that merges a PR (`gh pr merge` in any spelling, `--auto`, `--admin`, `gh api` to a pull request merge endpoint) unless it is `bash scripts/merge-pr.sh`; the message names that script. The rule judges argv, not substrings, so prose that mentions the words is allowed.

- The shell and TS verdicts MUST match on the shared parity rows.
- `scripts/land-branch.sh` MUST classify the branch; for `high` it MUST require a TTY and a typed confirmation, and MUST stop when there is no TTY.

## Decisions to confirm

- In solo-git mode the human is the only reviewer, so a TTY prompt is the handoff; an agent has no TTY and stops.

## Out of scope

- Merge routes outside GitHub; blocking `git merge` locally (the push to `main` is already blocked).

## Acceptance

```bash
bash scripts/test-merge-guard-hook.sh && node scripts/test-guard-git-normalize.js && bash scripts/test-land-branch-risk.sh && echo OK
```

## Verification Script

1. Pipe `{"tool_name":"Bash","tool_input":{"command":"gh pr merge 1 --squash"}}` to the hook; it exits 2 and names `scripts/merge-pr.sh`.
2. Pipe `bash scripts/merge-pr.sh 1`; it exits 0.
3. Pipe `echo "gh pr merge"`; it exits 0.
4. Run `land-branch.sh` on a branch that edits `hooks/`, with no TTY; it refuses.
