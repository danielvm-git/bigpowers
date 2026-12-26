# e94s01: Every PR gets a merge tier from the files it changes

<!-- story: e94s01 -->

Merge authority needs a decision that does not depend on the agent's mood. This story adds that decision: a tier (`low`, `medium`, `high`) computed from the paths a change touches, with the reason for each file.

## Requirements

### ADDED

- `specs/risk-paths.yaml` MUST hold the rules in order (first match wins), `default: high`, and an `ignore` list of generated paths. It is the only place a tier is defined.
- `scripts/classify-pr-risk.sh` MUST print JSON with `tier`, `reasons` (file, rule, tier), `ignored` and `truncated`, from `--files-from -`, `--range A..B` or `--pr N`.
- A renamed file MUST count under both its old and new path.
- An empty file list, a list that reaches the cap (`--max-files`, default 3000, the API limit), an unknown path, a name that is not a clean relative path, or any read error MUST give `high` (fail closed). A failure MUST say `classify_error` in `reasons` and exit 1; a normal verdict exits 0.
- `default` MUST be `high`; a policy with any other default is an error.
- `--policy-ref REF` MUST read the policy from that git ref, so a PR cannot loosen the policy it is judged by. `specs/risk-paths.yaml` and the classifier are themselves `high`.
- Only files that `sync-skills.sh` regenerates MUST be ignored, so every ignore glob sits under a path the CI drift diff checks. Files it does not regenerate (the Gemini extension hooks, `README.md`, `website/src/content/docs`) are classified like any other path.
- `--replay N` MUST classify the last N merged PRs and write the distribution to `specs/verifications/`; it MUST flag PRs that touched `hooks/` or `.github/workflows/`.
- ADR-0008 MUST record why merge authority is a second axis beside P0-P3.

## Decisions to confirm

- Tiers: `low` = docs and specs other than the doctrine; `medium` = the site and generated files CI does not verify; `high` = code that enforces a guard, ships CI or the installer, changes the supply chain, or changes what the agent obeys (skills, doctrine, instruction files in any case). The replay measured 7 low, 2 medium and 31 high of the last 40 PRs (the agent would merge 9, or 23%); `scripts/`, `tests/` and the inputs of the checks are high.
- `medium` is merged by the agent, as in the source flow. A stricter choice is to treat `medium` as `high` until the replay shows a quarter of PRs as `medium` with no regressions.

## Out of scope

- Merging, CI waiting and hooks (e94s02 to e94s04).

## Acceptance

```bash
bash scripts/test-classify-pr-risk.sh &&
bash scripts/classify-pr-risk.sh --replay 40 --out specs/verifications/risk-replay-2026-12-20.json &&
jq -e '[.prs[]|select(.touches_guard)|.tier]|all(.=="high")' specs/verifications/risk-replay-2026-12-20.json &&
echo OK
```

## Verification Script

1. Run `printf 'hooks/pre-tool-use.sh\n' | bash scripts/classify-pr-risk.sh --files-from -`; the tier is `high` and the reason names the rule.
2. Run it with `docs/x.md`; the tier is `low`.
3. Run it with `brand/new/path.txt`; the tier is `high`, because the path is unknown.
4. Open the replay file and read the distribution; it is a measurement, not a quota.
