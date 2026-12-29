# e95s05: Nothing reports a version older than the last release

<!-- story: e95s05 -->

Closes BUG-2026-12-28-recorded-version-behind-tag without committing from the release.

## Requirements

### MODIFIED

- **Before:** readers take the version from `state.yaml` or `package.json` on main. **After:** readers inside the repository MUST take it from the last git tag, or the field is removed where nothing needs it.
- The release MUST NOT push to `main`.

## Out of scope

- Changing how npm packages get their version.

## Acceptance

```bash
bash scripts/test-release-config-no-push.sh && bash scripts/check-spec-version-gap.sh --skip-block && bash tests/test-repo-version.sh
```

`--skip-block` because a feature branch counts as active work and the check then exits 3 by design (e83s05);
the command must give the same answer on any branch.

## Verification Script

1. Compare the version the project reports with `git describe --tags --abbrev=0`.
