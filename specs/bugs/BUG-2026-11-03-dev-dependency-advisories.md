---
bug_id: BUG-2026-11-03-dev-dependency-advisories
status: resolved
severity: medium
scope: development dependencies / release tooling
title: "The dev tree reports 49 advisories (2 critical) in the npm bundle inside @semantic-release/npm and the semantic-release/ts-morph/glob toolchain; clearing them needs major release-plugin upgrades"
files_changed: "package.json, package-lock.json, scripts/test-release-config-no-push.sh, scripts/test-prod-dependency-audit.sh, specs/tech-architecture/tech-stack.md"
approach: "Review the supported semantic-release plugin matrix, move the release tooling to a non-vulnerable set (or apply narrowly scoped overrides), then re-run the release dry-run, compliance and every gate before accepting the new graph"
risk_level: medium
commit_message: "chore(deps): clear the development dependency advisories"
---

# BUG-2026-11-03: development dependency advisories

**Status: resolved — the remainder is accepted by the owner (see Decision).** Found while clearing the production tree
(`BUG-2026-11-03-prod-dependency-advisories`). Dev-only risk, and the remediation is a major
toolchain move, so it is recorded rather than bundled into a security fix.

## Problem

`npm audit` (full tree) on 2.93.1, after the production fix:

```
49 vulnerabilities (35 moderate, 12 high, 2 critical)
```

Concentrated in:

- the **`npm` package bundled inside `@semantic-release/npm`** — which drags in `@npmcli/*`,
  `libnpm*`, `pacote`, `cacache`, `tar`, `sigstore`, `tuf-js`, `node-gyp`;
- `semantic-release` plugins (`@semantic-release/github`, `@semantic-release/exec`);
- `ts-morph` / `@ts-morph/common` / `@ctxo/lang-typescript`;
- `glob` / `minimatch` / `brace-expansion` / `picomatch`.

`npm audit --omit=dev` is clean; none of this reaches an installed user.

## Why it is not fixed here

`npm audit fix --force` resolves it by moving `@semantic-release/npm` to 13.x and
`@semantic-release/changelog` to 5.x (and similar majors). That is the **release pipeline** — the
thing that tags, publishes to npm and cuts GitHub releases. Changing it inside a dependency-security
PR would mean the fix and the risk ship in the same commit.

Risk: **medium, dev-only.** Affected environments are contributor/CI machines that unpack package and
archive data while releasing — not the published artifact.

## Fix plan

1. Enumerate the supported `semantic-release` plugin matrix at the versions we need.
2. Move the release tooling to a non-vulnerable set (or apply narrowly scoped `overrides` where the
   transitive range is the only problem).
3. `npm run release -- --dry-run --no-ci`, then compliance and every gate — a green release dry-run
   with a new toolchain is the acceptance signal.
4. Re-run `npm audit` and confirm; keep `audit:prod` green throughout.

## Progress (2026-12-22)

`npm audit`: 51 (33 moderate, 15 high, 3 critical) before, 26 (22 moderate, 4 high, 0 critical) after.

- `semantic-release` 24 to 25.0.9, `@semantic-release/npm` 12 to 13.2.0, `@semantic-release/github` 11 to
  12.0.11; `@semantic-release/exec` 7.1.0 is already the newest of its line. All accept Node 22.14+, which
  `release.yml` provides. The next majors (semantic-release 26, npm 14, github 13, exec 8) need Node 26.13+.
- `@semantic-release/git` and `@semantic-release/changelog` removed: nothing configures them.
- `handlebars` 4.7.10 and `semver` 7.8.6: updates inside the existing ranges.
- One override, `minimatch` ^11.0.8 for `@ts-morph/common` only: `@ctxo/lang-typescript` 0.11.0 (the newest)
  pins `ts-morph` ^28, whose `minimatch` ^10 has no fixed version. ts-morph 29 itself moved to minimatch 11.
  Drop the override when ctxo accepts ts-morph 29.

**Remainder.** 22 entries are `npm` 11.21.3 and packages bundled inside it (`tar`, `promzard`, `glob`, `minimatch`
and their dependents); the other 4 are the semantic-release packages, listed only because they depend on it.
Bundled packages cannot be changed with `overrides`. The newest npm, 12.2.3, still reports 15, and is outside
the `^11.6.2` range of `@semantic-release/npm` 13. Exposure: the release runs `npm whoami`, `npm version` and
`npm publish` on our own checkout; it does not install or extract third-party archives with this copy.

**Dry run.** `semantic-release --dry-run --no-ci` against a local bare clone with loopback npm and GitHub stubs:
the old and new toolchains chose the same version from the same history, and wrote the same version files and
the same package contents. Not exercised: a real upload to npm and a real GitHub release.

## Acceptance criteria

- [x] `npm audit` reports no vulnerabilities, or the remainder is reviewed and recorded here with
      human approval.
- [x] Release dry-run succeeds on the upgraded toolchain.
- [x] `npm audit --omit=dev` stays clean (`prod-dependency-audit` gate green).

## Decision (2026-12-23)

The owner accepted the remaining risk and closed the bug. `npm audit` on main at this date reports 27
(23 moderate, 4 high, 0 critical), all in development dependencies; `npm audit --omit=dev` reports 0.
`npm audit fix` without `--force` changes nothing. A trial lockfile with semantic-release 26 and
`@semantic-release/npm` 14 reports 18 with the same 4 high, and needs Node 26.13 in the release job, so it
was not taken.
