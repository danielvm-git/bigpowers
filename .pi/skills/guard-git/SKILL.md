---
name: guard-git
model: haiku
disable-model-invocation: true
description: "Block dangerous git commands (push, force push, reset --hard, clean, branch -D, checkout/restore .) and enforce Conventional Commits & Branch Protection before an AI agent runs them. Installs hook scripts for Claude Code, Cursor, Cursor CLI, and Gemini CLI; documents Google Antigravity Terminal deny lists. Use when the user wants git safety hooks, to block git push or destructive git in agents, or to mirror the same policy across AI coding tools."
---

# Guard Git
> **HARD GATE** — **HARD GATE** — Before committing, verify: branch is not main/master, author is correct, git user is configured. Bad commits are hard to fix.


Installs a shared hook that blocks destructive git operations and enforces workflow discipline. **Requires `jq` on the agent's PATH** when the hook runs.

## What gets blocked/enforced

- **Safety**: force push (`-f`, `--force`, `+refspec`), `reset` with `--hard`, `clean` with any `-f*`, `branch -D` / `--delete --force`, `checkout`/`restore`/`switch` that discard work (`-f`, `--discard-changes`, a whole-tree pathspec `.` `./` `:/` `*`), `push --mirror`, and a git alias or included config file (`-c alias.*`, `-c include.path`, `git config alias.*`, a `GIT_CONFIG*` variable).
- **Argv, not substrings**: the hook tokenizes each command, strips git's global options (`-C <path>`, `-c k=v`, `--no-pager`, `--git-dir=…`, and any other leading `-` option) and judges the `(subcommand, arguments)` pair — so `git -C repo reset -q --hard` is blocked, while `git push --force-with-lease` is allowed. Rules live in `scripts/lib/git-argv.js`, mirrored in `extensions/omp-hooks.ts`; `scripts/test-guard-git-normalize.js` fails if the two disagree.
- **PR merges**: `gh pr merge` (escaped, quoted, `$'...'`, brace words, grouped flags), a pull request merge endpoint, the branch `merges` endpoint and the GraphQL merge mutations are denied, so an agent merges only through `scripts/merge-pr.sh` (risk tier and CI lock). `GIT_BIGPOWERS_LAND=1` does not unlock them. See `docs/references/merge-by-risk.md`.
- **Command shape**: operators and newlines are split even when glued to a word (a quoted `';'` is data), and the payloads of `bash -c` (and other shells), `eval`, `env -S`, `$(...)` and backticks (also inside double quotes), here-strings, pipes into a shell, `name='several words'` values and `git rebase --exec` / `submodule foreach` / `bisect run` are expanded three levels deep (deeper is blocked), so `git status;git push -f` and `echo "$(git reset --hard)"` are caught. The hook fails closed without `jq` or when its helper gives no verdict. It is a best-effort barrier against accidental risky commands, not a complete defense against adversarial spellings: the branch ruleset with required status checks is the boundary. The limits and the open bypass classes are in `docs/references/merge-by-risk.md`.
- **Discipline**: Blocks direct commits or pushes to protected branches (`main`, `master`, `HEAD:refs/heads/main`, `--delete main`, `push.default=matching`, anywhere in the command; judged in the repository a `cd` or `git -C` moves to) unless `GIT_BIGPOWERS_LAND=1` (set only by `scripts/land-branch.sh`).
- **Allows**: `git push origin <feature-branch>` for backup/CI; solo land push to `main` only inside `land-branch.sh`.
- **Standardization**: Enforces [Conventional Commits](https://www.conventionalcommits.org/) for all `git commit` commands.
- **Secrets**: Blocks a `git commit` whose added lines hold a credential with a known format (private keys, AWS, GitHub, npm, Slack, Stripe, OpenAI and others), honours `.bigpowers/secret-allowlist`, and blocks when the scan cannot run — see [REFERENCE.md](../../../skills/guard-git/REFERENCE.md).
- **Production deploys**: `ask` in Claude Code, a confirm dialog in pi, a deny with the approval route in Cursor and Gemini — see [REFERENCE.md](../../../skills/guard-git/REFERENCE.md).

## Quick start

1. **Scope**: ask project-only vs global (paths differ per product).
2. **Link the hook** from the bigpowers package into the client's hooks directory ([REFERENCE.md](../../../skills/guard-git/REFERENCE.md)). A copy cannot find its helpers and blocks every commit.
3. **Check** that `node` and `jq` are on the PATH of the agent.
4. **Merge** the hook snippet from [REFERENCE.md](../../../skills/guard-git/REFERENCE.md) into the right settings file — do not wipe unrelated keys.
5. **Verify** with the tests in [REFERENCE.md](../../../skills/guard-git/REFERENCE.md).

| Client | Mechanism | Config |
|--------|-----------|--------|
| Claude Code | `PreToolUse` (Bash) | `.claude/settings.json` or `~/.claude/settings.json` |
| Cursor / Cursor CLI | `beforeShellExecution` | `.cursor/hooks.json` or `~/.cursor/hooks.json` |
| Gemini CLI | `BeforeTool` + `run_shell_command` | `.gemini/settings.json` or `~/.gemini/settings.json` |
| Google Antigravity | Built-in Terminal **Deny list** | Settings UI (no shell hook) |

**Modes (env on the hook command):** `GIT_GUARDRAILS_MODE` is `claude` (default) or `cursor` → stderr + exit `2` on block. Set `gemini` for Gemini CLI → JSON `decision` on stdout.

## Customization

The rule table lives in `scripts/lib/git-argv.js` (shell hooks) and is mirrored in `extensions/omp-hooks.ts`. Add a rule to both and a row to `specs/verifications/fixtures/guard-git-normalize.yaml`. The `gh` merge rules are in the same two files.

The TS side is judged through `evaluateBashCall()` — the single pure function the `tool_call` handler calls — so the fixture covers **every** rule (destructive argv, protected-branch push, Conventional Commits), not just the argv table. The gate (`node scripts/test-guard-git-normalize.js`) runs both implementations with `GIT_BIGPOWERS_LAND` unset and fails if they disagree, so a verdict can never depend on the developer's shell.

Protected-branch rules answer differently on `main` than on a feature branch, so a row that touches commit/push semantics states its `branch:` and both sides are run in it (the shell hook in a throwaway repo checked out on that branch). A row without `branch:` is judged on a feature branch. Do not pin the branch inside either implementation — that is what made the gate pass on PRs and fail on `main`.

## Advanced

Full JSON examples, merge rules, Antigravity deny-list entries, and test commands: [REFERENCE.md](../../../skills/guard-git/REFERENCE.md).



<!-- story: e01s03 -->

---

# Git guardrails — reference

## Navigation

| Lines | Section |
|-------|---------|
| 1 | Title |
| 3–18 | Navigation |
| 19–33 | Secret patterns (audit + pre-commit) |
| 34–38 | Production deploys |
| 39–56 | Copy layout |
| 57–82 | Claude Code |
| 83–103 | Cursor and Cursor CLI |
| 104–131 | Gemini CLI |
| 132–146 | Google Antigravity |
| 147–190 | Verify (local tests) |
| 191–204 | PR merges (e94) |

## Secret patterns (audit + pre-commit)

`scripts/lib/secret-scan.js` reads the lines that a `git commit` adds: the index, plus the working tree for
`commit -a`, `commit <path>` and a `git add` in the same command. It also reads the command itself (message,
heredocs). The formats are in `scripts/lib/secret-patterns.js`; each needs a fixed prefix or name and a random
part, so `ghp_xxxx`, a documented example or a PEM header without a key passes. A plain `password = "..."` is not
matched.

False positives go into `.bigpowers/secret-allowlist` with the user's consent (format: the `hook-commits` skill).
When the scan cannot run, the commit is blocked with the cause.

**Not seen:** a commit that a script or a git alias makes, `git merge --continue` and similar, and commands inside
`git submodule foreach`. The pre-commit step of `hook-commits` covers those. Secrets already in history need a
history scanner.

## Production deploys

`scripts/lib/deploy-gate.js` finds the deploy; the `deploy` skill's reference has the rules, the approval routes
and the log. The Cursor hook must run on every shell command for this, so its entry below has no `matcher`.

## Copy layout

The main script is `pre-tool-use.sh`. Link it; do not copy it: it finds its rules in `scripts/lib/` of the package.

```bash
ln -s "$(npm root -g)/bigpowers/hooks/pre-tool-use.sh" <hooks-dir>/pre-tool-use.sh
```

Example project locations:

- Claude: `.claude/hooks/`
- Cursor: `.cursor/hooks/`
- Gemini: `.gemini/hooks/`

Use the same layout for user-level hooks (`~/.claude/hooks`, `~/.cursor/hooks`, `~/.gemini/hooks`).

---

## Claude Code

Hook command does **not** need `GIT_GUARDRAILS_MODE` (defaults to `claude`). The matcher must include `Edit` and `Write`: with `Bash` alone, the file-edit rules never run.

**Project** (`.claude/settings.json`):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|Edit|Write",
        "hooks": [
          {
            "type": "command",
            "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/pre-tool-use.sh"
          }
        ]
      }
    ]
  }
}
```

---

## Cursor and Cursor CLI

Use `beforeShellExecution`. Set `GIT_GUARDRAILS_MODE=cursor`.

**Project** (`.cursor/hooks.json`):

```json
{
  "version": 1,
  "hooks": {
    "beforeShellExecution": [
      {
        "command": "GIT_GUARDRAILS_MODE=cursor .cursor/hooks/pre-tool-use.sh"
      }
    ]
  }
}
```

---

## Gemini CLI

Use `BeforeTool` with matcher `run_shell_command`. Set **`GIT_GUARDRAILS_MODE=gemini`**.

**Project** (`.gemini/settings.json`):

```json
{
  "hooks": {
    "BeforeTool": [
      {
        "matcher": "run_shell_command",
        "hooks": [
          {
            "name": "git-guardrails",
            "type": "command",
            "command": "GIT_GUARDRAILS_MODE=gemini \"$GEMINI_PROJECT_DIR\"/.gemini/hooks/pre-tool-use.sh",
            "timeout": 5000
          }
        ]
      }
    ]
  }
}
```

---

## Google Antigravity

Add **Deny list** entries in **Antigravity → Settings → Terminal**:

- `git push --force`
- `git push origin main`
- `git push origin master`
- `git reset --hard`
- `git clean`
- `git branch -D`
- `git checkout .`
- `git restore .`

---

## Verify (local tests)

**1. Block push to main without land mode (Claude mode):**
```bash
echo '{"tool_input":{"command":"git push origin main"}}' | ./pre-tool-use.sh
# Expected: exit 2, protected branch message
```

**2. Allow push to main with GIT_BIGPOWERS_LAND=1:**
```bash
GIT_BIGPOWERS_LAND=1 echo '{"tool_input":{"command":"git push origin main"}}' | ./pre-tool-use.sh
# Expected: exit 0 (when on main)
```

**3. Allow push to feature branch:**
```bash
echo '{"tool_input":{"command":"git push -u origin feat/my-task"}}' | ./pre-tool-use.sh
# Expected: exit 0
```

**4. Conventional Commits (Gemini mode):**
```bash
echo '{"tool_input":{"command":"git commit -m \"bad message\""}}' | GIT_GUARDRAILS_MODE=gemini ./pre-tool-use.sh
# Expected: exit 0, {"decision":"deny", "reason":"..."}
```

**5. Protected Branch commit (Cursor mode):**
```bash
# Run on 'main' branch
echo '{"command":"git commit -m \"feat: valid message\""}' | GIT_GUARDRAILS_MODE=cursor ./pre-tool-use.sh
# Expected: exit 2, "Direct commits to protected branch 'main' are forbidden"
```

**6. Land script exists:**
```bash
test -x scripts/land-branch.sh && echo OK
```

**7. Allow (Gemini mode):**
```bash
echo '{"tool_input":{"command":"git status"}}' | GIT_GUARDRAILS_MODE=gemini ./pre-tool-use.sh
# Expected: exit 0, {"decision":"allow"}
```

## PR merges (e94)

The hook denies a PR merge that does not go through `scripts/merge-pr.sh`. Check it:

```bash
echo '{"tool_name":"Bash","tool_input":{"command":"gh pr merge 1 --squash"}}' | bash hooks/pre-tool-use.sh
# Expected: exit 2, message names scripts/merge-pr.sh
echo '{"tool_name":"Bash","tool_input":{"command":"bash scripts/merge-pr.sh 1 --dry-run"}}' | bash hooks/pre-tool-use.sh
# Expected: exit 0
bash scripts/test-merge-guard-hook.sh && node scripts/test-guard-git-normalize.js
```

The hook is installed per user: the rules apply on your machine after the release that contains them is installed.
The guards of Cline, CodeBuddy, Codex, Hermes, Kilocode, Qwen, Trae and Windsurf still match literal substrings.
