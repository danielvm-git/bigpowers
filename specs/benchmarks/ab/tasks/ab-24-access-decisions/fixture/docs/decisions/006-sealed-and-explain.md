# 006 Sealed folders and explanations

Status: accepted. Changes record 003 and record 004.

1. `seal(path)` seals a path. For a check at or below a sealed path, allow rules from above it do
   not apply; deny rules from above still do. Rules on the sealed path itself and below it apply.
   With several sealed paths the deepest one counts.
2. A deny on a path above can no longer be overridden below it when its subject is `everyone`:
   it beats every other rule. Other denies still follow record 003.
3. An owner rule now counts as a rule for a group zero steps away: it loses to a rule naming the
   user and beats every other group. (Replaces record 004 point 3.)
4. `explain(user, action, resource)` returns `{ allowed, rule }`, where `rule` is the id of the
   rule that decided, or `null`. When several tied rules decide, it is the one granted first.
