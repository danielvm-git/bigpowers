# Audit UX — One-time repo setup

<!-- FORK-017: run this once per repo, before the first story audit. The story
skill checks for its marker and stops without it. Keep this file free of story
details: it sets up the repo, not a screen. -->

## Purpose

Setup creates the shared ground the story audits stand on: the browser config,
the personas, the sign-in commands and a proven readiness check. Run it once.
Re-run it when a role, an entity, an outbound channel or the base address
changes.

## When to run

- Before the first audit-ux story in a repo.
- After a new role, a new list, a new outbound channel or a new base address.

## Rules

- The owner approves personas and every `NEEDS OWNER` line before it is written.
- NEVER put a secret value in a file. Config carries environment variable names only.
- NEVER use a production tenant. Setup uses scratch tenants only.
- NEVER press an outbound button during the smoke run. Walk only a sign-in and a page open.
- Run the Docker runner when the config says `runner: docker`. Native install needs sudo on most hosts.

## 1. Config

1. Run `node <skill-dir>/scripts/discover-ui-review.mjs --root . --out specs/tech-architecture/ui-review.yaml`.
2. An existing file means merge by hand. The script refuses to overwrite it.
3. Fill every `NEEDS OWNER` line: `base_url`, `start`, `auth_command`, probe arguments.
4. Show the `render` block to the owner. Get approval before the sign-in step.

## 2. Personas

1. Read the product documents first: scope, vision, tier drafts, persona notes.
2. Read the roles in the code. A persona matches a real role and a real task.
3. Draft 1 to 3 personas from [templates/personas.yaml](templates/personas.yaml).
4. Write the file only after the owner approves the draft.

## 3. Decisions log

Copy [templates/ux-decisions.md](templates/ux-decisions.md) to `specs/product/ux-decisions.md`.
The log starts empty. Story audits append proposal verdicts to it.

## 4. Sign-in

1. Write one sign-in command per role. It writes a storage state file.
2. The command reads credentials from environment variables only.
3. Run each command once. Confirm the storage state file exists.
4. Record the commands under `ux.roles`. Record the primary one as `render.auth_command`.

## 5. ux specifics

| Key | Fill it from |
|---|---|
| `ux.tenants` | Two scratch tenants: `walk` and `machine`. They MUST differ |
| `ux.never` | Outbound buttons by accessible name, in the UI language: issue, send, pay |
| `ux.outbound` | Config keys naming each channel target, e.g. `tax_authority: NAV_MODE` |
| `ux.glossary` | The glossary path, e.g. `specs/product/GLOSSARY_LATEST.yaml` |
| `ux.log` | The command printing the server log, with `{since}` for the run start time |

## 6. Seeder decision

1. Check for a `seed` command with `--count`, a `reset` and a `count`.
2. A seeder exists: record it under `ux.entities` with list, states and sort control.
3. No seeder exists: leave `ux.entities` empty. Volume, odd, state and collate passes stay Not covered.
4. Offer the seeder as a separate story through change-request. Do NOT build it in setup.

## 7. Readiness proof

1. `curl` the base address. Expect an answer below 500.
2. Run each role sign-in command. Expect a storage state file.
3. With a seeder: run `reset`, `seed` with `n=3`, `count`. Expect 3. Run `reset` again.
4. Start `walk.mjs serve`, send one `goto`, then `stop`. Expect one recorded step.
5. Add `.audit-ui/` and `.audit-ux/` to `.gitignore` when missing.

A failure stops setup. Report the failing command, its output and the remedy.

## 8. Mark setup done

Add this block to `specs/tech-architecture/ui-review.yaml`:

```yaml
setup:
  status: done
  date: 2026-01-01
  by: owner
```

audit-ux reads this marker. It stops without it and points back to this file.
