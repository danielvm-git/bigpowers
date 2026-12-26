---
disable-model-invocation: true
name: hook-commits
model: haiku
metadata: {bigpowers-effort: standard}
description: Set up pre-commit hooks with lint-staged (Prettier), type checking, and tests in the current repo. Use when user wants to add pre-commit hooks, set up Husky, configure lint-staged, or add commit-time formatting/typechecking/testing.
---

# Hook Commits
> **HARD GATE** — **HARD GATE** — Pre-commit and commit-msg hooks must run before any commit lands. Skipping hooks (`--no-verify`) is forbidden unless explicitly authorized for a specific commit and documented.


## What This Sets Up

- **Husky** pre-commit hook
- **lint-staged** running Prettier on all staged files
- **Prettier** config (if missing)
- **typecheck** and **test** scripts in the pre-commit hook
- **Secret scan** of the staged lines, with an allowlist for known false positives

## Steps

### 1. Detect package manager

Check for `package-lock.json` (npm), `pnpm-lock.yaml` (pnpm), `yarn.lock` (yarn), `bun.lockb` (bun). Use whichever is present. Default to npm if unclear.

### 2. Install dependencies

Install as devDependencies:

```
husky lint-staged prettier
```

### 3. Initialize Husky

```bash
npx husky init
```

This creates `.husky/` dir and adds `prepare: "husky"` to package.json.

### 4. Create `.husky/pre-commit`

Write this file (no shebang needed for Husky v9+):

```
node scripts/lib/secret-scan.js --staged
npx lint-staged
npm run typecheck
npm run test
```

**Adapt**: Replace `npm` with detected package manager. If repo has no `typecheck` or `test` script in package.json, omit those lines and tell the user. The scan needs the bigpowers `scripts/` link (`bigpowers init`); without it, omit that line too.

### Secret scan and its allowlist

The scan blocks a commit whose added lines hold a credential with a known format (private key, AWS, GitHub, npm, Slack, Stripe, OpenAI, Anthropic and others; the list is `scripts/lib/secret-patterns.js`). It prints file, line, rule and a fingerprint, never the value. The agent hook (`hooks/pre-tool-use.sh`) runs the same scan before an agent's `git commit`; the pre-commit step also covers commits made by hand.

On a hit: take the value out, stage again, and revoke the credential if it was ever pushed. For a false positive, **ask the user**, then add one line to `.bigpowers/secret-allowlist` and commit that file:

```
sha256:<fingerprint from the message>   # why it is not a secret
path:tests/fixtures/** private-key      # path glob, and optionally one rule
```

If the scan cannot run (git fails, unknown folder, no `node`), the commit is blocked and the message names the cause.

### 5. Create `.lintstagedrc`

```json
{
  "*": "prettier --ignore-unknown --write"
}
```

### 6. Create `.prettierrc` (if missing)

Only create if no Prettier config exists. Use these defaults:

```json
{
  "useTabs": false,
  "tabWidth": 2,
  "printWidth": 80,
  "singleQuote": false,
  "trailingComma": "es5",
  "semi": true,
  "arrowParens": "always"
}
```

### 7. Verify

- [ ] `.husky/pre-commit` exists and is executable
- [ ] `.lintstagedrc` exists
- [ ] `node scripts/lib/secret-scan.js --staged` exits 0, and `.bigpowers/secret-allowlist` is not ignored by git
- [ ] `prepare` script in package.json is `"husky"`
- [ ] `prettier` config exists
- [ ] Run `npx lint-staged` to verify it works

### 8. Commit

Stage all changed/created files and commit with message: `chore: add pre-commit hooks (husky + lint-staged + prettier)`

This will run through the new pre-commit hooks — a good smoke test that everything works.

## Notes

- Husky v9+ doesn't need shebangs in hook files
- `prettier --ignore-unknown` skips files Prettier can't parse (images, etc.)
- The pre-commit runs lint-staged first (fast, staged-only), then full typecheck and tests

