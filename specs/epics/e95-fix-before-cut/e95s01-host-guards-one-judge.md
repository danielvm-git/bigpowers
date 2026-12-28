# e95s01: Every host git guard gives the same verdict as the Claude guard

<!-- story: e95s01 -->

Closes BUG-2026-12-28-host-git-guards-miss-commands. Guards for other hosts match raw text; they must judge the parsed command.

## Requirements

### MODIFIED

- **Before:** each host guard has its own literal patterns. **After:** every guard (codex, codebuddy, qwen, trae, windsurf, hermes shell and plugin, cline, kilocode, shared core) MUST reach the verdict of `hooks/pre-tool-use.sh` for the git commands in one shared fixture list.
- A guard that cannot parse the command (for example `node` missing) MUST block and say why.
- A template copied into a user project MUST still work there: state how it finds the judge, and test it from a copy outside this repository.
- Each host keeps its own output format for a block.

## Out of scope

- `bigpowers guard install` and deleting the `guard-git` skill (e56).
- New rules in the Claude guard.

## Acceptance

```bash
bash scripts/test-host-guard-parity.sh && node scripts/test-guard-git-normalize.js
```

## Verification Script

1. Run `bash scripts/test-host-guard-parity.sh`; it lists every host and ends with no disagreement.
