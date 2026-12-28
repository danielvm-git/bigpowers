# UX decisions

<!-- DRAFT template. Copy to specs/product/ux-decisions.md. audit-ux reads this file before it proposes anything, and appends the owner's verdicts after each review. -->

audit-ux reads this log before each proposal. A rejected pattern NEVER returns for the same scope. A pattern accepted in two stories becomes a house-rule candidate.

## Rejected proposals

| Date | Story | Pattern | Scope | Reason (the owner's words) |
|---|---|---|---|---|
| YYYY-MM-DD | eNNsYY | XP-ENTRY-1 | `/clients/new` | "<reason>" |

## Accepted proposals

| Date | Story | Pattern | Scope | Delivered in |
|---|---|---|---|---|
| YYYY-MM-DD | eNNsYY | XP-SAFE-1 | invoice list | eNNsYYu2 |

## House rules

A house rule turns a pattern into a requirement for this repo. audit-ux then reports a missing house rule as a finding, not a proposal.

| Date | Rule | From pattern | Applies to | Priority when missing |
|---|---|---|---|---|
| YYYY-MM-DD | "<rule in one sentence>" | XP-ENTRY-1 | every create form for a repeated entity | P1 |

## Rule overrides

| Date | Rule | Change | Reason |
|---|---|---|---|
| YYYY-MM-DD | X-ERR-10 | Validate on blur for standalone fields | "<reason>" |
