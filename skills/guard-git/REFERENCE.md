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

