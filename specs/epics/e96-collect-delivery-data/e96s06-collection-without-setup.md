# e96s06: Usage collection and the Story trailer are set up without a manual step

<!-- story: e96s06 -->

The collectors of e96 exist, but each one waits for a command that a person has to remember.

## Requirements

### ADDED

- One setup command MUST install the commit-msg trailer hook in a clone, and running it twice MUST change nothing.
- A Claude Code session in a set-up clone MUST record cost and tokens without exporting variables by hand.
- When usage is not collected, the report MUST say `not measured` and MUST NOT record zero.

## Out of scope

- Hosts other than Claude Code.
- Sending telemetry anywhere but the loopback receiver.

## Acceptance

```bash
bash scripts/test-setup-collection.sh
```

## Verification Script

1. Run the setup in a fresh clone, make one story commit and check it carries `Story:`.
2. Start a session, then run `bash scripts/collect-usage.sh report` and check it shows a cost.
