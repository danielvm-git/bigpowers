# `--map`: an effort too big for one session

Keep a map of the open decisions in `specs/product/DECISION-MAP_LATEST.md` and resolve them one at a time.

Plan, don't do: each entry is a question whose answer is a decision, not a build slice. The map is done when nothing is left to decide before someone builds.

## The map

```markdown
## Destination
<what reaching the end looks like, in one or two lines>

## Notes
<domain, standing preferences>

## Decisions so far
- <decision title>: one-line gist

## Open decisions
- [ ] <question> (research | prototype | grilling | task) blocked by: <title or none>

## Not yet specified
<in-scope questions you cannot phrase sharply yet>

## Out of scope
<work ruled beyond the destination>
```

## Chart the map

1. Name the destination by asking about it.
2. Surface the open decisions breadth-first. If there is no fog, the work fits one session: skip the map.
3. Write each decision with its type and what blocks it. Charting resolves nothing.

| Type | Who | Purpose |
|------|-----|---------|
| research | agent alone | Find facts in docs or APIs |
| prototype | with the user | Cheap artifact to react to |
| grilling | with the user | One question at a time |
| task | either | Manual work that unblocks a decision |

## Work the map

1. Pick an unblocked open decision. Resolve only one per session (research excepted).
2. Record it under "Decisions so far", turn newly sharp questions from "Not yet specified" into open decisions, and move anything past the destination to "Out of scope".
