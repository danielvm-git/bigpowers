# ADR-0009: MCP Config Ownership — One Profile, Projected per Host

<!-- story: e52s02 -->

**Status:** Accepted
**Date:** 2026-12-21
**Epic:** e52 (MCP integration profile, GH #217)

## Context

Three MCP config files touch `bigpowers-mcp`, each read by a different host, with no recorded owner:

| File | Read by | What went wrong |
|------|---------|-----------------|
| Project `.mcp.json` | OMP plugins, Claude Code project scope, and pi's `pi-mcp-adapter` | pi treats its servers as untrusted project servers and prints `Project servers blocked: bigpowers-mcp` on every start (#210) |
| pi's `mcp.json` | pi | `pi-mcp-adapter` strips keys pi's schema lacks (`directTools`, `toolExposure`) and reports `Ignored settings` (#211) |
| `mcp-adapter.json` (`~/.pi/agent/` or `.pi/`) | `pi-mcp-adapter` | Only place adapter keys and `settings.projectServers` take effect; the adapter refuses `projectServers` in a project file |

Other facts already recorded in `docs/references/bigpowers-mcp.md` (e52s01):

- OMP expands `${OMP_PLUGIN_ROOT}`; Claude Code project scope leaves an unset `${VAR}` literal, so every
  reference carries a `:-.` default (#168). `${workspaceFolder}` breaks OMP spawn (#123).

## Decision

1. **One source.** bigpowers declares its MCP servers once, in `.bigpowers/mcp.profile.yaml` (e52s03).
   Nobody hand-edits the generated host files for bigpowers servers.
2. **Ownership by file:**

   | File | Owner | Contents bigpowers writes |
   |------|-------|---------------------------|
   | Project `.mcp.json` | bigpowers generator | Server definitions for OMP and Claude Code, with `:-.` defaults |
   | `mcp-adapter.json` | bigpowers generator for adapter keys; the user for `settings.*` | Adapter-only keys (`directTools`, `toolExposure`) |
   | pi's `mcp.json` | The user | Nothing. bigpowers never writes pi's own file |

3. **Hosts without MCP get nothing.** The generator emits no file for a host that has no MCP support.
4. **Project servers are opt-in.** A contributor clone runs no project server until the user approves it:
   pi's interactive prompt, or `settings.projectServers: "allow"` in the user-global `mcp-adapter.json`.
   bigpowers never writes `settings.projectServers` for the user.
5. **Changes go through the profile.** A new server or key is added to the profile and regenerated;
   `scripts/generate-mcp-config.sh` (e52s03) is the only writer.

## Consequences

- e52s03 builds the profile and generator; e52s04 smoke-tests the server from both an installed package and
  an OMP plugin.
- The `Project servers blocked` warning in pi stays until the user opts in. That is the intended trust
  boundary, not a defect.
- Reopen this ADR if pi's schema starts accepting adapter keys, or if a new host reads `.mcp.json` with
  different trust rules.
