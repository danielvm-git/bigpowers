#!/usr/bin/env bash
# story: BUG-2026-10-25-release-not-gated BUG-2026-10-25-pages-not-gated
# test-ci-pipeline-contract.sh — the CI shape the portfolio template requires
# (danielvm-git/.github, docs/concept/github-actions-best-practices.md):
#
#   1. one pipeline, .github/workflows/test-build-release.yml, holds every gate
#      job and the release job; the workflows it replaced are gone
#   2. release needs: every gate job and runs only on push to main — a release
#      that does not wait for the gates publishes unverified builds
#   3. no ubuntu-latest; every non-local action is pinned to a 40-char SHA
#   4. every job has timeout-minutes
#   5. release and Pages never cancel a run in progress
#   6. the Pages deploy lives either in the pipeline (needing every gate job) or
#      in deploy.yml, where a workflow_run trigger on "Test Build Release" plus
#      a conclusion == 'success' / head_branch == 'main' condition is the gate.
#      Either way a red gate cannot publish (BUG-2026-10-25-pages-not-gated).
#
# Agent workflows (agent-locks.yml, generated agentics-maintenance.yml) are
# exempt from 3–4 per migration plan v2.
#
# Usage: bash scripts/test-ci-pipeline-contract.sh [--self-test] [workflows-dir]
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/skill-common.sh"
resolve_repo_root
cd "$REPO_ROOT"
source scripts/lib/python-env.sh
resolve_python >/dev/null || exit 1

check_dir() { # $1 = workflows dir; prints violations, exits non-zero on any
  "$PYTHON" "$REPO_ROOT/scripts/lib/ci_pipeline_contract.py" "$1"
}

# Anti-vacuity: a conforming fixture passes, and each rule fails on its own breach.
self_test() {
  local tmp ok=1
  tmp=$(mktemp -d)
  trap "rm -rf '$tmp'" EXIT
  local pin="actions/checkout@9c091bb21b7c1c1d1991bb908d89e4e9dddfe3e0"
  local deploy="actions/deploy-pages@cd2ce8fcbc39b97be8ca5fce6e763baed58fa128"
  write_fixture() { # $1 = dir
    mkdir -p "$1"
    cat > "$1/test-build-release.yml" <<YAML
on: push
jobs:
  sync: {runs-on: ubuntu-22.04, timeout-minutes: 10, steps: [{uses: $pin}]}
  verification-gates: {runs-on: ubuntu-22.04, timeout-minutes: 15, steps: [{run: "true"}]}
  skill-verify: {runs-on: ubuntu-22.04, timeout-minutes: 10, steps: [{run: "true"}]}
  story-verify: {runs-on: ubuntu-22.04, timeout-minutes: 10, steps: [{run: "true"}]}
  release:
    needs: [sync, verification-gates, skill-verify, story-verify]
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-22.04
    timeout-minutes: 15
    concurrency: {group: release, cancel-in-progress: false}
    steps: [{run: "true"}]
  pages-build:
    needs: [sync, verification-gates, skill-verify, story-verify]
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-22.04
    timeout-minutes: 15
    steps: [{run: "true"}]
  pages-deploy:
    needs: pages-build
    runs-on: ubuntu-22.04
    timeout-minutes: 15
    concurrency: {group: pages, cancel-in-progress: false}
    steps: [{uses: "$deploy"}]
YAML
  }
  expect() { # $1 = label, $2 = want pass|fail, $3 = dir
    local out
    if out=$(check_dir "$3" 2>&1); then got=pass; else got=fail; fi
    # A crash is not a verdict: it would make every "expect fail" case pass
    # for the wrong reason and hide a broken checker.
    if grep -q 'Traceback (most recent call last)' <<<"$out"; then
      echo "FAIL ($1): checker crashed instead of returning a verdict"; ok=0; return
    fi
    if [ "$got" = "$2" ]; then echo "PASS ($1)"; else echo "FAIL ($1): got $got, want $2"; ok=0; fi
  }

  write_fixture "$tmp/good"; expect "conforming pipeline passes" pass "$tmp/good"

  write_fixture "$tmp/no-needs"
  sed -i.bak 's/needs: \[sync, verification-gates, skill-verify, story-verify\]/needs: [sync]/' "$tmp/no-needs/test-build-release.yml"
  expect "release missing gate needs fails" fail "$tmp/no-needs"

  write_fixture "$tmp/latest"
  sed -i.bak 's/runs-on: ubuntu-22.04, timeout-minutes: 15/runs-on: ubuntu-latest, timeout-minutes: 15/' "$tmp/latest/test-build-release.yml"
  expect "ubuntu-latest fails" fail "$tmp/latest"

  write_fixture "$tmp/tag"
  sed -i.bak "s|$pin|actions/checkout@v7|" "$tmp/tag/test-build-release.yml"
  expect "tag-pinned action fails" fail "$tmp/tag"

  write_fixture "$tmp/cancel"
  sed -i.bak 's/cancel-in-progress: false/cancel-in-progress: true/' "$tmp/cancel/test-build-release.yml"
  expect "cancellable release fails" fail "$tmp/cancel"

  write_fixture "$tmp/retired"; : > "$tmp/retired/publish.yml"
  expect "retired workflow present fails" fail "$tmp/retired"

  write_fixture "$tmp/pages-needs"
  sed -i.bak '/pages-build:/{n;s/needs: \[.*\]/needs: [sync]/;}' "$tmp/pages-needs/test-build-release.yml"
  expect "Pages deploy missing gate needs fails" fail "$tmp/pages-needs"

  write_fixture "$tmp/pages-always"
  sed -i.bak '/pages-deploy:/{n;s/needs: pages-build/needs: pages-build\
    if: always()/;}' "$tmp/pages-always/test-build-release.yml"
  expect "Pages deploy with always() fails" fail "$tmp/pages-always"

  write_fixture "$tmp/pages-anyref"
  sed -i.bak '/pages-build:/{n;n;s/if: .*/if: github.event_name == '"'push'"'/;}' "$tmp/pages-anyref/test-build-release.yml"
  expect "Pages deploy not limited to main fails" fail "$tmp/pages-anyref"

  write_fixture "$tmp/pages-cancel"
  sed -i.bak 's/group: pages, cancel-in-progress: false/group: pages, cancel-in-progress: true/' "$tmp/pages-cancel/test-build-release.yml"
  expect "cancellable Pages deploy fails" fail "$tmp/pages-cancel"

  # v3 pair: the deploy may leave the pipeline, but only behind a workflow_run
  # gate on a successful run — the invariant behind BUG-2026-10-25-pages-not-gated.
  write_deploy_fixture() { # $1 = dir, $2 = job if-condition, $3 = on: block
    mkdir -p "$1"
    cat > "$1/test-build-release.yml" <<YAML
on: push
jobs:
  sync: {runs-on: ubuntu-22.04, timeout-minutes: 10, steps: [{uses: $pin}]}
  verification-gates: {runs-on: ubuntu-22.04, timeout-minutes: 15, steps: [{run: "true"}]}
  skill-verify: {runs-on: ubuntu-22.04, timeout-minutes: 10, steps: [{run: "true"}]}
  story-verify: {runs-on: ubuntu-22.04, timeout-minutes: 10, steps: [{run: "true"}]}
  release:
    needs: [sync, verification-gates, skill-verify, story-verify]
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-22.04
    timeout-minutes: 15
    concurrency: {group: release, cancel-in-progress: false}
    steps: [{run: "true"}]
YAML
    cat > "$1/deploy.yml" <<YAML
$3
jobs:
  deploy:
    if: $2
    runs-on: ubuntu-22.04
    timeout-minutes: 15
    steps: [{uses: "$deploy"}]
YAML
  }
  local wr_on="on:
  workflow_run:
    workflows: [\"Test Build Release\"]
    types: [completed]"
  local gated="github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.head_branch == 'main'"

  write_deploy_fixture "$tmp/deploy-ok" "$gated" "$wr_on"
  expect "v3 pair: deploy.yml gated by workflow_run passes" pass "$tmp/deploy-ok"

  # Gating propagates through needs:, so the condition may sit on an ancestor —
  # this is the shape the real deploy.yml uses (gate on build, deploy needs build).
  write_deploy_fixture "$tmp/deploy-needs-ok" "true" "$wr_on"
  sed -i.bak 's|^jobs:|jobs:\n  build:\n    if: github.event.workflow_run.conclusion == '\''success'\'' \&\& github.event.workflow_run.head_branch == '\''main'\''\n    runs-on: ubuntu-22.04\n    timeout-minutes: 10\n    steps: [{run: "true"}]|' "$tmp/deploy-needs-ok/deploy.yml"
  sed -i.bak '/^  deploy:/a\
    needs: build' "$tmp/deploy-needs-ok/deploy.yml"
  expect "deploy gated via a needs: ancestor passes" pass "$tmp/deploy-needs-ok"

  write_deploy_fixture "$tmp/deploy-ungated" "github.event.workflow_run.head_branch == 'main'" "$wr_on"
  expect "deploy.yml without a success gate fails" fail "$tmp/deploy-ungated"

  write_deploy_fixture "$tmp/deploy-norun" "$gated" "on: push"
  expect "deploy.yml not triggered by workflow_run fails" fail "$tmp/deploy-norun"

  write_fixture "$tmp/pages-split"
  printf 'on: push\njobs:\n  deploy: {runs-on: ubuntu-22.04, timeout-minutes: 15, steps: [{uses: %s}]}\n' \
    "$deploy" > "$tmp/pages-split/docs-site.yml"
  expect "Pages deploy in an unrelated workflow fails" fail "$tmp/pages-split"

  # v3 pair: release may live in release.yml, gated by a successful pipeline run.
  write_release_fixture() { # $1 = dir, $2 = release job if-condition
    mkdir -p "$1"
    cat > "$1/test-build-release.yml" <<YAML
on: push
jobs:
  sync: {runs-on: ubuntu-22.04, timeout-minutes: 10, steps: [{uses: $pin}]}
  verification-gates: {runs-on: ubuntu-22.04, timeout-minutes: 15, steps: [{run: "true"}]}
  skill-verify: {runs-on: ubuntu-22.04, timeout-minutes: 10, steps: [{run: "true"}]}
  story-verify: {runs-on: ubuntu-22.04, timeout-minutes: 10, steps: [{run: "true"}]}
YAML
    cat > "$1/release.yml" <<YAML
on:
  workflow_run:
    workflows: ["Test Build Release"]
    types: [completed]
concurrency: {group: release, cancel-in-progress: false}
jobs:
  release:
    if: $2
    runs-on: ubuntu-22.04
    timeout-minutes: 15
    steps: [{run: "true"}]
YAML
  }

  write_release_fixture "$tmp/release-ok" "$gated"
  printf 'on:\n  workflow_run:\n    workflows: ["Test Build Release"]\n    types: [completed]\njobs:\n  deploy:\n    if: %s\n    runs-on: ubuntu-22.04\n    timeout-minutes: 15\n    steps: [{uses: "%s"}]\n' \
    "$gated" "$deploy" > "$tmp/release-ok/deploy.yml"
  expect "v3 pair: release.yml gated by workflow_run passes" pass "$tmp/release-ok"

  write_release_fixture "$tmp/release-ungated" "github.event.workflow_run.head_branch == 'main'"
  printf 'on:\n  workflow_run:\n    workflows: ["Test Build Release"]\n    types: [completed]\njobs:\n  deploy:\n    if: %s\n    runs-on: ubuntu-22.04\n    timeout-minutes: 15\n    steps: [{uses: "%s"}]\n' \
    "$gated" "$deploy" > "$tmp/release-ungated/deploy.yml"
  expect "release.yml without a success gate fails" fail "$tmp/release-ungated"

  write_release_fixture "$tmp/release-cancel" "$gated"
  printf 'on:\n  workflow_run:\n    workflows: ["Test Build Release"]\n    types: [completed]\njobs:\n  deploy:\n    if: %s\n    runs-on: ubuntu-22.04\n    timeout-minutes: 15\n    steps: [{uses: "%s"}]\n' \
    "$gated" "$deploy" > "$tmp/release-cancel/deploy.yml"
  sed -i.bak 's/cancel-in-progress: false/cancel-in-progress: true/' "$tmp/release-cancel/release.yml"
  expect "cancellable release.yml fails" fail "$tmp/release-cancel"

  [ "$ok" -eq 1 ] && echo "OK: pipeline contract self-test" || { echo "pipeline contract self-test FAILED"; exit 1; }
}

if [ "${1:-}" = "--self-test" ]; then
  self_test
  exit 0
fi

dir="${1:-.github/workflows}"
if check_dir "$dir"; then
  echo "OK: CI pipeline contract ($dir)"
else
  echo "CI pipeline contract violated — see danielvm-git/.github docs/concept/github-actions-best-practices.md"
  exit 1
fi
