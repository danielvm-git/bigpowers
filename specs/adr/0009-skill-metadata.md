# ADR-0009: Skill Metadata Lives in the `metadata:` Block

<!-- story: e91s02 -->

**Status:** Accepted
**Date:** 2026-12-21
**Epic:** e91 (Move bigpowers metadata out of the Agent Skills frontmatter contract, GH #215)

## Context

Every `skills/*/SKILL.md` frontmatter carries bigpowers keys next to the spec keys:
`model:` (80 skills), `effort:` (80) and `phase:` (4), plus `# story:` comments. Twice a host parser broke on
what bigpowers put in that block (#108, #173; e91s01 moved HTML-comment story tags back to `#` comments).

What the two specs that govern this block say (read 2026-12-21):

- **Agent Skills** ([agentskills.io/specification](https://agentskills.io/specification)) defines `name`,
  `description`, `license`, `compatibility`, `metadata` and `allowed-tools`. `metadata` is "a map from string
  keys to string values" for properties the spec does not define, with reasonably unique key names.
- **Claude Code** ([code.claude.com/docs/en/skills](https://code.claude.com/docs/en/skills)) adds its own
  fields, including `model` and `effort`, and ignores unknown fields. It keeps `metadata` as a free-form map and
  does not act on it. Its `effort` accepts only `low`, `medium`, `high`, `xhigh` and `max`.

Two findings follow:

1. `model:` and `effort:` are not bigpowers-private. Claude Code acts on them, and only on Claude Code's values.
2. bigpowers' `effort:` values are `standard` (76) and `light` (4), which are not Claude Code values. The field
   reads as a Claude Code setting but carries bigpowers' own tier vocabulary
   (BUG-2026-12-21-skill-effort-not-host-values).

## Options

| | `metadata:` block in SKILL.md | Sidecar `skill.meta.yaml` |
|-|-------------------------------|---------------------------|
| Spec-legal in every host | Yes, the spec's own extension point | Yes, outside the frontmatter |
| Files per skill | 1 | 2; every adapter, installer and package list must carry the second |
| Drift risk | None, one file | Sidecar and SKILL.md can disagree or be split by a copy |
| Readers | One YAML parse of the frontmatter | A second file lookup in each reader |
| Values | Strings only, per spec | Any YAML |

## Decision

1. **Carrier: the `metadata:` block.** bigpowers' own data moves under `metadata:` with `bigpowers-`
   prefixed keys and string values: `bigpowers-model`, `bigpowers-effort`, `bigpowers-phase`. No sidecar.
2. **Story tags stay `#` comments** in the frontmatter. YAML parsers drop them, so no host sees them, and
   `trace-stories` already reads them (e91s01).
3. **Host fields are projected, never authored.** Source `SKILL.md` files carry no top-level `model:` or
   `effort:`. Adapters that render for a host which honors those fields write them in the rendered copy,
   mapping bigpowers tiers to that host's values (for Claude Code: `light` → `low`, `standard` → `medium`,
   `deep` → `high`; model aliases pass through).
4. **The frontmatter allowlist** is the Agent Skills keys plus the host keys an adapter projects. The source
   validator (e91s04) accepts Agent Skills keys and `#` comments only.

## Consequences

- e91s03 migrates `model`/`effort`/`phase` into `metadata:` and updates every reader
  (`scripts/lib/skill-common.sh`, the adapters' `IR_MODEL`, trace and catalog scripts).
- **Claude Code needs a rendered copy.** Today `installGlobal('claude')` links `skills/` directly, so Claude
  Code reads source frontmatter. Once source carries no `model:`/`effort:`, Claude Code loses per-skill model
  routing unless the claude install links a rendered tree with projected fields. e91s03 must add that render
  (or keep the claude link on source and accept no routing) before removing the keys.
- Until e91s03 ships, the invalid `effort:` values stay. Claude Code ignores or rejects them per skill; the
  bug above tracks it.
- e91s03 and e91s04 wait for e56 (catalog reclassification), so skills e56 deletes are not migrated.
- Supersedes the frontmatter part of ADR-0006: model tiers are still declared per skill, now under
  `metadata.bigpowers-model`.
