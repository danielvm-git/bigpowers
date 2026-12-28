# e96s01: Story commits carry the Story: trailer without anyone typing it

<!-- story: e96s01 -->

Cycle metrics attribute work by the `Story:` trailer, and no December commit had it.

## Requirements

### ADDED

- A commit made while a story is active MUST get `Story: <id>` with no typing, on any host that commits through git.
- With no active story, or two candidates, the commit MUST stay untouched and MUST NOT fail.
- The squash commit on main MUST keep the trailer.
- No AI attribution line is added.

## Out of scope

- Rewriting past commits.

## Acceptance

```bash
bash scripts/test-add-story-trailer.sh
```

## Verification Script

1. Start a story, commit, and run `git log -1 --format=%(trailers)`.
