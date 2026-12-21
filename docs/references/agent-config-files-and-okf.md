# Agent Configuration Files & OKF Cross-Reference

**Added:** 2026-07-03 | **Source:** session research

---

## 1. Agent Configuration Files by Tool

Every AI coding tool loads one or more markdown files as persistent agent instructions.
The file name, loading strategy, and activation model differ per tool.

| Tool | Config File(s) | Loading Strategy | Activation | Docs |
|------|---------------|------------------|------------|------|
| **Claude Code** | `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md` (2.1.277+) | Walks directory tree up from cwd, concatenates all found; reads `AGENTS.md` through the built-in agents-md plugin per `instructionFiles` | Always on | https://code.claude.com/docs/en/memory#agents-md |
| **Gemini CLI / Agy** | `GEMINI.md` | Hierarchical, configurable via `context.fileName` | Always on | https://github.com/google-gemini/gemini-cli/blob/HEAD/docs/cli/gemini-md.md |
| **pi** | `CLAUDE.md`, `AGENTS.md`, `SYSTEM.md` | Global (`~/.pi/agent/`) → parent dirs → cwd | Always on | https://pi.dev/docs/latest/quickstart |
| **OpenCode** | `AGENTS.md`, `opencode.json` | Project root; config precedence: remote > global > custom > project | Always on | https://opencode.ai/docs/rules/ |
| **Codex CLI** (OpenAI) | `AGENTS.md`, `.codex/config.toml` | Global (`~/.codex/`) → project (`.codex/`) | Always on | https://developers.openai.com/codex/guides/agents-md |
| **GitHub Copilot** | `AGENTS.md`, `.github/copilot-instructions.md` | Nearest `AGENTS.md` in directory tree wins | Always on | https://docs.github.com/copilot/customizing-copilot/adding-custom-instructions-for-github-copilot |
| **Cline** | `.clinerules/` | Also auto-detects `.cursorrules`, Windsurf rules | Always on | https://docs.cline.bot/customization/cline-rules |
| **Roo Code** | `.roo/rules/*.md` | YAML frontmatter: `alwaysApply`, glob patterns, manual; also reads `CLAUDE.md` | Controlled per rule | https://agentconfig.ing/files/roo-rules/ |
| **Aider** | `.aider.conf.yml`, `CONVENTIONS.md` | YAML config: `~/.aider.conf.yml` → repo → cwd (last wins) | Always on | https://aider.chat/docs/config/aider_conf.html |
| **Kiro** | `.kiro/steering/*.md`, agent `.md` profiles | Explicit wiring via `resources` field in JSON config | Opt-in, per-agent | https://kiro.dev/docs/cli/steering/ |
| **Windsurf** | `.windsurf/rules/*.md`, `.windsurfrules` (legacy) | Project-local; 4 activation modes | `always_on`, `model_decision`, `glob`, `manual` | https://agentconfig.ing/files/windsurf-rules-md/ |
| **Lovable** | `AGENTS.md`, Workspace Knowledge | Shared with Copilot/Codex CLI; also `SKILL.md` folders | Always on | https://docs.lovable.dev/features/knowledge |
| **Cursor** | `.cursor/rules/*.mdc` | Project-local with glob patterns | File-pattern matching | https://docs.cursor.com/context/rules-for-ai |
| **Amazon Q Developer** | `.amazonq/cli-agents/*.json` | Workspace (`.amazonq/`) or user-wide (`~/.aws/amazonq/`) | Per-agent name | https://aws.github.io/amazon-q-developer-cli/agent-format.html |
| **Continue** | `.continue/rules/` (via `config.yaml`) | System message injected into Agent, Chat, Edit modes | Always on | https://docs.continue.dev/customize/deep-dives/rules |

### Comparison Matrix

| | Hierarchical? | Activation control | Multiple files? | Shared standard? |
|---|---|---|---|---|
| Claude Code | Yes (tree walk) | Always on | Yes (`.local.md` variant) | Proprietary |
| Gemini/Agy | Yes (configurable) | Always on | No (single file) | Proprietary |
| pi | Yes (global→parent→cwd) | Always on | Yes (`AGENTS.md` fallback) | Reads both CLAUDE.md & AGENTS.md |
| OpenCode | No (project root) | Always on | Yes (`opencode.json` companion) | AGENTS.md open standard |
| Codex CLI | Yes (global→project) | Always on | Yes (`config.toml` companion) | AGENTS.md open standard |
| GitHub Copilot | Yes (nearest in tree) | Always on | Yes (`copilot-instructions.md`) | AGENTS.md open standard |
| Cline | No (project-local) | Always on | Yes (`.clinerules/` directory) | Reads `.cursorrules`, Windsurf rules |
| Roo Code | No (project-local) | Per-rule (always/glob/manual) | Yes (`.roo/rules/` directory) | Reads CLAUDE.md |
| Aider | Yes (home→repo→cwd) | Always on | Yes (`CONVENTIONS.md`) | Proprietary (YAML config) |
| Kiro | No (explicit wiring) | Opt-in per agent | Yes (steering directory) | Proprietary |
| Windsurf | No | 4 modes (`always_on`, `auto`, `glob`, `manual`) | Yes (rules directory) | Proprietary (`.windsurfrules` legacy) |
| Lovable | No | Always on | Yes (Knowledge + Skills) | AGENTS.md open standard |
| Cursor | No (project-local) | Glob-based auto-inclusion | Yes (`.mdc` directory) | Proprietary |
| Amazon Q Developer | Yes (user→workspace) | Per-agent name | Yes (`.json` agent directory) | Proprietary (JSON, not Markdown) |
| Continue | No (project-local) | Always on | Yes (`.continue/rules/`) | Proprietary (YAML config) |

### Key takeaway

`CLAUDE.md` and `AGENTS.md` are emerging as the two dominant patterns:

- **`CLAUDE.md`** — Anthropic's hierarchical tree-walk model. Also read by pi and Roo Code. Best for monorepos with layered conventions.
- **`AGENTS.md`** — Open standard adopted by Codex, OpenCode, GitHub Copilot, Lovable, and Factory. Simpler, single-file-at-root pattern. Most portable across tools.

**Symlink pattern**: create `AGENTS.md` as the single source, then symlink `CLAUDE.md` → `AGENTS.md` for Claude Code compatibility. Cline, Windsurf, and Cursor can also be pointed at it via their respective rule directories.

### Claude Code and AGENTS.md (2.1.277+)

Claude Code 2.1.277 (2026-09-18) reads `AGENTS.md` through a built-in plugin. Its `instructionFiles` option
(**Project instructions** in `/config`) has four modes:

| Mode | What Claude reads |
|------|-------------------|
| `claude-md-or-agents-md` (default) | `CLAUDE.md` files, or `AGENTS.md` when no `CLAUDE.md`, `.claude/CLAUDE.md` or `CLAUDE.local.md` exists in cwd or above |
| `claude-md-and-agents-md` | Both; each directory's `CLAUDE.md` first. An `AGENTS.md` already loaded through a `CLAUDE.md` import or symlink is not read twice |
| `claude-md` | `CLAUDE.md` files only |
| `managed-only` | Managed `CLAUDE.md` and auto memory only |

The option lives under `pluginConfigs` → `cc-plugin-agents-md@builtin` → `options.instructionFiles` in user or
managed settings (`agents-md@builtin` before 2.1.285); project settings files ignore it.

- **Version floor:** 2.1.277. Before 2.1.281, Bedrock sessions and sessions with telemetry off read `CLAUDE.md` only.
- **Why seed keeps the `CLAUDE.md` symlink:** it covers those older sessions, and Claude reads the content once in every mode.
- **`CLAUDE.local.md` gotcha:** it counts as a `CLAUDE.md` in the default mode, so a lone one hides `AGENTS.md`.
