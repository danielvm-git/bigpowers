<!-- story: e95s01 -->
# Host git guard templates

Every `pre-tool-git-guard.sh`, plugin and Hermes hook here, and
`skills/guard-git/scripts/block-dangerous-git.sh`, asks one judge: `scripts/hooks/host-judge.js`, which runs
`hooks/pre-tool-use.sh`. A template has no rules of its own, apart from `rm -rf /`.

A copied template finds the package in this order: `$BIGPOWERS_HOME`, the folders above the template, the
folders above the working directory (also `node_modules/bigpowers`), beside the `bigpowers` command, and the
global npm folder of `node`. The guard blocks, and says why, when `node` or the package is missing.

The guard needs `node`, `bash` and `jq`. A production deploy is denied, because these hosts have no reliable
"ask". Check with `bash scripts/test-host-guard-parity.sh`.
