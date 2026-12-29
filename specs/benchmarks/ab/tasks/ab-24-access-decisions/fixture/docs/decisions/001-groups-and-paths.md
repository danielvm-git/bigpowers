# 001 Groups and paths

Status: accepted

1. Groups may contain groups, to any depth. A membership that would make a group contain itself,
   directly or not, is refused with an error whose `code` is `cycle`, and changes nothing.
2. A rule on a path also covers everything below it. `/a` covers `/a/b`, never `/ab`.
3. Actions are `read`, `write` and `delete`. The rule action `*` means all three. Any other
   action, in a rule or a check, is an error with `code` `invalid`.
4. `effect` is `allow` or `deny`. A deny always beats an allow.
