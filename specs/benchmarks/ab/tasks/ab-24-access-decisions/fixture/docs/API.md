# Access

`createAccess({ clock })` — `clock.now()` gives epoch milliseconds.

- `addMember(group, member)`: `member` is a user (`user:ann`) or a group (`group:eng`).
- `addResource(path, { owner })`: a path such as `/acme/docs/plan`.
- `grant(rule)`: `{ subject, action, resource, effect = 'allow' }`, returns the rule id
  (`r1`, `r2`, …). `revoke(id)` removes it.
- `check(user, action, resource)` returns `true` or `false`.

`src/routes.js` serves this over HTTP (`src/server.js`); `src/import-policy.js` is the export used by
the back office.
