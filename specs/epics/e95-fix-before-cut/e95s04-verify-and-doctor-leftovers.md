# e95s04: setup --verify exists and doctor covers the duplicates of every host

<!-- story: e95s04 -->

The two acceptance gaps left in GH #214 and the checks of GH #216 worth keeping. This is missing scope, not a defect.

## Requirements

### MODIFIED

- **Before:** `bigpowers setup --verify` answers `Unknown option`. **After:** it MUST run the same check as `install.sh --verify`.
- The check MUST report duplicate copies for every host in `distribution-targets.yaml`, not only pi.
- Doctor stays offline: package freshness is not added.

## Out of scope

- Moving sync-skills render targets into distribution-targets.yaml.

## Acceptance

```bash
node bin/bigpowers.js setup --verify
```

## Verification Script

1. Run `bigpowers setup --verify`; it prints each duplicate path or says there is none.
