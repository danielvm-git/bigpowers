# Merge by Risk

<!-- story: e94s05 -->

Who may press merge depends on which files a change touches. The agent merges low and medium changes
once CI is green on the exact head commit, and hands high changes to you. This page is the reference;
the decision record is `specs/adr/0008-merge-authority-follows-path-risk.md`.

## The two axes

| Axis | Values | Decides |
|------|--------|---------|
| P0 to P3 (`CONVENTIONS.md`) | critical to low | how deeply to verify |
| Merge tier | `low`, `medium`, `high` | who may merge |

A P0 story can be a docs change and a P3 story can be a script that gates releases, so the two are separate.

## How a tier is decided

`scripts/classify-pr-risk.sh` reads `specs/risk-paths.yaml`. The tier of a change is the highest tier of
any file in it. For each file the first matching rule wins, and a path no rule names is `high`.

| Tier | What it covers here | Who merges |
|------|---------------------|-----------|
| `low` | `docs/` and `specs/` other than the doctrine and the policy, `*.md` | the agent |
| `medium` | `website/`, `.gitignore`, generated files CI does not verify | the agent |
| `high` | hooks, CI workflows, **all of `skills/`**, the doctrine (`docs/PRINCIPLES.md`, `docs/references/`, `specs/adr/`, `constitution.md`, `CONVENTIONS.md`), instruction files at any depth and in any case (`**/CLAUDE.md`, `claude.md`, `AGENTS.md`, `GEMINI.md`), hand-made files in `.cursor/` and `.gemini/`, `package.json` (also the site's), **all of `scripts/` and `tests/`**, the inputs of the checks (`specs/verifications/features`, `steps`, `fixtures`, waivers, allowlists), the policy itself, and any unknown path | you |

A skill is what the agent executes and the doctrine is what every agent follows, so a change to either can
change what the agent obeys: both are high (owner decision, PR 275). Instruction names match in any case,
because a case-insensitive file system (macOS) serves `claude.md` as `CLAUDE.md`.

It fails closed: an empty file list, a list at the API cap, a name that is not a clean relative path, a
policy whose `default` is not `high`, and any error all give `high`. A rename counts under both names.
Files that `sync-skills.sh` regenerates are ignored, because CI's drift gate catches a hand edit there. The ignore list names exact shapes, and `scripts/test-generated-trees-owned.sh` checks that every ignored file belongs to a real skill (and that a `.pi/skills` copy has its source file), because sync never deletes a stray file.

`merge-pr.sh` and `land-branch.sh` read the policy from the base branch. They also check that the merge
scripts and the classifier they run are the base branch's: when they run from the repository being merged
and those files differ from the base, the tier is high (`engine_differs`). So a PR that changes the
classifier is never judged by its own copy.

```bash
printf 'hooks/pre-tool-use.sh\n' | bash scripts/classify-pr-risk.sh --files-from -
bash scripts/classify-pr-risk.sh --pr 123
bash scripts/classify-pr-risk.sh --replay 40 --out specs/verifications/risk-replay.json
```

## Merging

```bash
bash scripts/merge-pr.sh <pr> [--dry-run] [--timeout 1500] [--interval 30]
```

| Exit | Meaning | What the agent does |
|------|---------|---------------------|
| 0 | merged (or `--dry-run` would merge) | go on to `release-branch` step 7b |
| 1 | blocked: failed or cancelled check, closed or draft PR, merge refused | fix the cause, do not retry blindly |
| 2 | checks still pending at the timeout | run again; use `--timeout` |
| 3 | needs a human | stop, report the reasons, print the command it gave |
| 4 | no checks, or nothing passed | wait for CI to start, or fix CI |
| 5 | the head moved after the checks | run it again |
| 64 | bad usage | fix the call |

The script waits for every check to finish, refuses a PR with no checks or only skipped ones, re-reads the
head just before merging, and pins the merge to the head it checked. It talks to GitHub over REST only
(`gh api`), so it also works where GraphQL is refused; `--delete-branch` removes the remote branch and leaves
the local one. **The wait can take up to 25
minutes: run it in the background**, not as one blocking command.

The policy is read from the PR's base branch, so a PR cannot loosen the rule it is judged by.
**Until `specs/risk-paths.yaml` is on the base branch, every PR reads as high** and a human merges it,
including the PR that introduces the policy.

## What stops the shortcuts

**The hook is a best-effort barrier against accidental risky git and gh commands, not a complete defense
against adversarial spellings.** A text guard cannot match every way a shell can spell a command; five
rounds of blind review kept finding new ones (see the known limits). The enforcement boundary is the
branch ruleset of `main` with required status checks ("Your part: the ruleset" below).

The hook denies an agent command that merges: `gh pr merge`, the pull request merge endpoint (also
percent-encoded, in other case or with a query or fragment), the branch `merges` endpoint and the GraphQL
mutations `mergePullRequest`, `mergeBranch`, `enablePullRequestAutoMerge` and `enqueuePullRequest`. It
reads the command as the shell does: quotes, backslashes, `$'...'` (also `\u`) and `$"..."`, line
continuations, nested brace words, comments, heredoc bodies and quoted heredoc delimiters, program names in
any case and option prefixes (`--har`). A quoted or escaped operator (`';'`) is data, not a separator. It
looks behind `;`, `&&`, a newline, `$(...)` and backticks (also inside double quotes), `bash -c` (and
the other shells, `script -c`), `eval`, `env -S`, `watch`, `ssh`, `su`, `flock`, `tmux`, `pwsh`,
`parallel`, `npx -c`, `npm exec -c`, a here-string, a redirect and a pipe into a shell (also after `sudo`,
`env` or `timeout`), a `name='several words'` value, and the commands git runs itself (`rebase --exec`,
`submodule foreach`, `bisect run`), up to three levels deep. A deeper payload is blocked. A GraphQL merge
mutation anywhere in a command that calls `gh api` is blocked, so a document on standard input is caught.
A git alias or an included config file (`-c alias.*`, `-c include.path`, `git config alias.*`, a
`GIT_CONFIG*` variable) is blocked, because it can run any command. Outside land mode a push to `main` or
`master` is blocked however it is spelled (`HEAD:heads/main`, `HEAD` from `main`, `--all`, a glob,
`-c remote.*.push`, `push.default=matching`), and so is a commit on them. Both rules judge the branch
the command runs on: the hook follows `cd`, `pushd`, `popd`, `git -C`, `--git-dir` and `GIT_DIR`, and a
`checkout`, `switch` or `branch -m` earlier in the same command. A switch or `cd` that can fail counts as
done only behind `&&`, so from `main` write `git switch -c feat && git commit`, not `;`. A commit or push
whose directory or branch cannot be read (`cd "$DIR" && git commit`) is blocked.
`GIT_BIGPOWERS_LAND=1` does not unlock a merge. The hook fails closed: without `jq` it blocks a shell
command, and when node runs but the helper gives no verdict it blocks; only a missing node falls back to
literal patterns. `scripts/land-branch.sh` (solo-local) pins the branch to one commit, classifies it and,
for a high one, needs a terminal and the typed branch name, so an agent without a terminal stops.

## Tuning the policy

Measure first, then edit `specs/risk-paths.yaml` (a high change, so you merge it):

1. `bash scripts/classify-pr-risk.sh --replay 40 --out specs/verifications/risk-replay.json`
2. Read `distribution` and the `triggers` of the high ones. The distribution is a measurement, not a target.
3. Narrow a rule only when the files it names cannot weaken a guard or the supply chain.
4. Keep every PR that touched `hooks/` or `.github/workflows/` high; the replay flags them with `touches_guard`.

The last 40 merged PRs (2026-11-06 to 2026-12-20) give 7 low, 2 medium and 31 high, so the agent would have merged 9. This repository mostly changes gates, hooks, CI and the installer, so expect less autonomy than in an application repository.

## Using it in another project

The policy is per repository. Without `specs/risk-paths.yaml` on the base branch every PR reads high and a
human merges it, which is safe. To enable the agent path, copy the file, replace the paths with yours and keep
`default: high`.

## Your part: the ruleset

The agent path is a barrier, not a boundary: another host without the hook, or a shell, can still merge. The
boundary is the branch protection of `main`. The ruleset `default-branch-gate` on this repository today blocks
only deletion and non-fast-forward pushes. Add **Require status checks to pass** with the checks of
`Test Build Release`; that is a repository setting only the owner can change, and the agent does not.

## Known limits

- The hook reads command text. It cannot see a word built at run time (`bash -c "$VAR"`, `g${x}h`,
  `git push ${x:---force}`, `$(printf ...)`, `base64 -d | bash`, arguments that `xargs` reads from a pipe, a
  glob that matches only through the file system), a GraphQL query read from a file, a
  `gh alias`, a script file piped into a shell, a script that calls `gh pr merge` inside, another interpreter
  (`python -c`, `node -e`, `perl -e`), or config set earlier in a file (a `push.default` or an alias written
  by an editor). It also does not cover another CLI (`hub pr merge`) or a direct ref update through
  `gh api repos/.../git/refs/...`.
- The branch it judges can still be wrong when something other than `checkout`, `switch` or `branch -m`
  moves it (`git symbolic-ref`, `git stash branch`, `git rebase <upstream> main`, `gh pr checkout`), when the
  directory changes through a program option (`env -C`, `sudo -D`), `CDPATH` or an alias or function named
  `cd`, in the second round of a loop, in a function defined before the switch and called after it, and while a
  background switch still runs. It follows bash: a part of a pipeline is a subshell (in zsh the last is not).
- It reads quotes, expansions and redirects as bash does. A command whose quotes other shells read differently
  (`"${x:-'"'}"`), or with substitutions nested more than 64 deep, is blocked: write it in a simpler form. A
  command that bash rejects for an unterminated quote is still judged, with that quote read as text.
- It cannot tell a command from data: `echo gh pr merge docs` and a heredoc line that spells a merge are
  blocked (a false positive, the safe direction). Quote the text. A heredoc that is the message of a
  `git commit`, `git tag`, `gh pr` or `gh issue` command (`-F -`, `--body-file -`, `"$(cat <<'EOF' ...)"`) is
  read as text, unless the command sits in a group, uses an option the hook does not know, or sends its output
  to a file or a program other than `tail`, `head`, `grep`, `cat` and `wc`.
- It reads the multi-word values of `git config`, not a single word that names a script (`core.hooksPath`).
- `land-branch.sh` asks for a terminal and the branch name. A process that opens a pseudo-terminal can supply
  both, so this stops a tool-driven shell, not a determined one. The ruleset is the boundary; this limit is
  accepted (owner decision, PR 275).
- The guards of Cline, CodeBuddy, Codex, Hermes, Kilocode, Qwen, Trae and Windsurf, and the shared core that
  Cursor and Gemini use, still match literal substrings. See `specs/verifications/generalize-sweep-BUG-2026-12-20-guard-argv-bypass-separators.json`.
- The hook that runs on your machine is the installed copy. It gets these rules only after the release that
  contains them is installed (`bigpowers update`).
