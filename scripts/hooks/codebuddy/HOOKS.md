# CodeBuddy Hook Templates (Wave A)

Shipped under `scripts/hooks/codebuddy/` — copy to user config in Wave B.

## Events

- `PreToolUse`
- `PostToolUse`
- `PostToolUseFailure`
- `SessionStart`
- `SessionEnd`
- `Stop`
- `SubagentStart`
- `SubagentStop`
- `UserPromptSubmit`
- `Notification`
- `PermissionRequest`
- `PreCompact`
- `PostCompact`

## Security

Templates use fixed guard logic only — no dynamic eval.

## Git guard judge

The guard template judges commands with the same helper as `hooks/pre-tool-use.sh`
(`scripts/lib/git-argv.js`), so this host blocks and allows the same git commands as Claude Code.
It finds the helper through `BIGPOWERS_GIT_ARGV`, then `BIGPOWERS_ROOT`, then the checkout above
the template, then the `bigpowers` command on `PATH`. A copy in a user project needs `bigpowers`
installed (`npm install -g bigpowers`) or `BIGPOWERS_ROOT` set. When node or the helper is
missing the guard blocks the command and says why.
