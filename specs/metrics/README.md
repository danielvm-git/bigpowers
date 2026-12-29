# specs/metrics - Cycle Time Ledger

Stores per-story delivery metrics written by release-branch after each story lands.

## cycle-times.yaml schema

```yaml
stories:
  - id: e01s01
    epic: e01
    bcps: 3
    start: "2026-06-10T09:45:00Z"
    end: "2026-06-10T11:15:00Z"
    cycle_minutes: 90
    bcp_per_hour: 2.0
```

Fields: `id`, `epic`, `bcps`, `start` (ISO 8601), `end` (ISO 8601), `cycle_minutes`, `bcp_per_hour`

## Merge rows (e96s02, e96s04)

`scripts/record-at-merge.sh`, run by `.github/workflows/record-merge.yml`, writes one JSON line per
merged story to `specs/metrics/merge-ledger.jsonl` on the `metrics` branch, so it never pushes to main.

| Field | Meaning |
|-------|---------|
| `story`, `repo`, `pr`, `merged_at` | what was merged; the story comes from the `Story:` trailer, else a lone id in the branch name or title scope |
| `first_commit_at`, `lead_time_minutes` | first commit of the story (author date) to merge |
| `commits`, `rework_commits` | commits of the story, and those dated after the first review by someone else or the first red check |
| `gate_failures` | failed or timed-out check runs per check name, over all commits of the PR |
| `reasons` | why a field is `null`; a null value is never estimated |

A force-pushed PR has `rework_commits: null`. Checks of commits removed by a force push are not counted.
A PR that names no story gets no row.

## Cost and tokens (e96s03)

`scripts/collect-usage.sh` receives Claude Code's OpenTelemetry events on loopback and writes
`specs/metrics/usage.local.jsonl` (ignored by git). Opt in: `serve`, then `eval "$(bash
scripts/collect-usage.sh env)"` before `claude`.

Names used, from <https://code.claude.com/docs/en/monitoring-usage> (read 2026-12-28): event
`claude_code.api_request` (`event.name` = `api_request`) with `model`, `skill.name`, `cost_usd`,
`input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_creation_tokens`, `request_id`.
The matching metrics are `claude_code.cost.usage` and `claude_code.token.usage`. Nothing else in an
event is stored. A missing value or host reads `not measured`.
