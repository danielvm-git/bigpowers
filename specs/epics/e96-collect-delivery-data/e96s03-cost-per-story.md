# e96s03: Cost and tokens per story and per skill come from Claude Code telemetry

<!-- story: e96s03 -->

Claude Code exports cost and token counts with the skill name over OpenTelemetry.

## Requirements

### ADDED

- First check the current Claude Code telemetry documentation and record the metric and attribute names used.
- Opt in only; nothing leaves the machine unless the user points the exporter elsewhere.
- No prompt or file content is stored.
- A host with no telemetry MUST show `not measured`.

## Out of scope

- Other hosts.

## Acceptance

```bash
bash scripts/test-collect-usage.sh
```

## Verification Script

1. Run one story with telemetry on and read its cost row.
