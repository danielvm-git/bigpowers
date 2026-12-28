# e98s01: The A/B suite has tasks the agent alone fails some of the time

<!-- story: e98s01 -->

A suite where both arms pass everything cannot show a gain.

## Requirements

### ADDED

- At least 4 tasks MUST have a vanilla mean score below 0.7 on the default model, in a measured report under `specs/benchmarks/reports/`.
- Each task MUST follow the design rules of `specs/benchmarks/HARDER-TASKS_LATEST.md`, with its own content.
- The measuring run needs Docker and a paid model key, so the maintainer runs it.

## Out of scope

- The frontier model run and the cost cut (later stories).
- Changing how results are scored.

## Acceptance

```bash
ls specs/benchmarks/reports/AB-2027-*.yaml
```

## Verification Script

1. Read the report; count the tasks with vanilla score below 0.7.
