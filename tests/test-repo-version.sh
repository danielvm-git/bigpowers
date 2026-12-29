#!/usr/bin/env bash
# story: e95s05
# test-repo-version.sh — nothing inside the repository reports a version older than the last release.
#
# BUG-2026-12-28-recorded-version-behind-tag: the release no longer commits back to main, so package.json and
# specs/state.yaml stay at the version of the last commit that changed them (2.99.3) while the last tag is
# newer. A reader of the checkout got an old number. Inside a checkout the version now comes from the last git
# tag; in an installed package, which has no git history of its own, it still comes from package.json.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION_JS="$REPO_ROOT/scripts/lib/cli-version.js"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
pass=0; fail=0
ok()  { printf 'ok   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf 'FAIL %s\n' "$1"; fail=$((fail + 1)); }

# version_of <root>: what the CLI shows for the package rooted there.
version_of() { node -e 'process.stdout.write(require(process.argv[1]).readPackageVersion(process.argv[2]))' "$VERSION_JS" "$1" 2>/dev/null || true; }

new_checkout() { # <dir> <package version> : a git checkout with a package.json
  mkdir -p "$1"; git -C "$1" init -q -b main
  printf '{"name":"x","version":"%s"}\n' "$2" > "$1/package.json"
  git -C "$1" add . && git -C "$1" -c user.email=t@t -c user.name=t commit -q -m "chore: init"
}

# T1 — a checkout reports the last tag, not the stale package.json.
new_checkout "$TMP/co" 0.0.1
git -C "$TMP/co" tag v1.2.3
got="$(version_of "$TMP/co")"
[[ "$got" == "1.2.3" ]] && ok "T1 a checkout reports the last tag (1.2.3), not package.json (0.0.1)" || bad "T1 got '$got'"

# T2 — the highest release tag wins, in version order, and tags that are not releases are ignored.
git -C "$TMP/co" tag v1.10.0; git -C "$TMP/co" tag v1.9.0; git -C "$TMP/co" tag latest; git -C "$TMP/co" tag v2.0.0-rc.1
got="$(version_of "$TMP/co")"
[[ "$got" == "1.10.0" ]] && ok "T2 highest release tag wins in version order, ignoring non-release tags (1.10.0)" || bad "T2 got '$got'"

# T3 — no tag: fall back to package.json.
new_checkout "$TMP/untagged" 4.5.6
got="$(version_of "$TMP/untagged")"
[[ "$got" == "4.5.6" ]] && ok "T3 a checkout with no release tag falls back to package.json" || bad "T3 got '$got'"

# T4 — the case that must not break: an installed package inside someone else's git repository. It has no .git of
# its own, so the project's tags are not its version.
new_checkout "$TMP/project" 9.9.9
git -C "$TMP/project" tag v7.7.7
mkdir -p "$TMP/project/node_modules/bigpowers"
printf '{"name":"bigpowers","version":"2.103.4"}\n' > "$TMP/project/node_modules/bigpowers/package.json"
got="$(version_of "$TMP/project/node_modules/bigpowers")"
[[ "$got" == "2.103.4" ]] && ok "T4 an installed package inside a project repo reports its own package.json, not the project's tag" || bad "T4 got '$got' (the project's tag is 7.7.7)"

# T5 — this repository: what it reports is its last tag.
if git -C "$REPO_ROOT" tag --list 'v[0-9]*' | grep -q .; then
  want="$(git -C "$REPO_ROOT" tag --list 'v[0-9]*.[0-9]*.[0-9]*' --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -1)"; want="${want#v}"
  got="$(version_of "$REPO_ROOT")"
  [[ "$got" == "$want" ]] && ok "T5 this repository reports its last tag ($want)" || bad "T5 got '$got', last tag is '$want'"
else
  echo "skip T5: no release tag in this clone (a shallow CI checkout); package.json is the fallback there"
fi

# T6 — the committed mirrors that went stale are gone, so no reader can show them.
if grep -qE '^bigpowers_version:' "$REPO_ROOT/specs/state.yaml"; then bad "T6 specs/state.yaml still carries bigpowers_version"; else ok "T6 specs/state.yaml no longer carries a stale bigpowers_version"; fi
if node -e 'const d=require("js-yaml").load(require("fs").readFileSync(process.argv[1],"utf8"));process.exit(d.release&&d.release.last_tag?1:0)' "$REPO_ROOT/specs/state.yaml" 2>/dev/null; then ok "T7 specs/state.yaml no longer carries a stale release.last_tag"; else bad "T7 specs/state.yaml still carries release.last_tag"; fi

# T8 — the gap check on this repository's own specs reports no gap, against the version a checkout shows.
rc=0; out="$(bash "$REPO_ROOT/scripts/check-spec-version-gap.sh" --project "$REPO_ROOT" --skip-block --json 2>&1)" || rc=$?
want="$(version_of "$REPO_ROOT")"
if [[ $rc -eq 0 ]] && grep -q "\"installed_version\": *\"$want\"" <<<"$out"; then ok "T8 the gap check finds no gap and reports the checkout's version ($want)"; else bad "T8 rc=$rc out: $out"; fi

# T9 — a project whose stamp is behind the installed version is still a gap (the check can still fail).
mkdir -p "$TMP/proj/specs"; printf 'bigpowers_version: 0.0.1\nactive_flow: null\n' > "$TMP/proj/specs/state.yaml"
rc=0; out="$(bash "$REPO_ROOT/scripts/check-spec-version-gap.sh" --project "$TMP/proj" --skip-block --json 2>&1)" || rc=$?
if [[ $rc -eq 1 ]] && grep -qE '"gap": *true' <<<"$out"; then ok "T9 a project stamped 0.0.1 is still reported as a gap"; else bad "T9 rc=$rc out: $out"; fi

printf '\n%s\n' "$( [ "$fail" -eq 0 ] && echo "PASS: $pass/$((pass + fail)) repo-version checks" || echo "FAIL: $fail of $((pass + fail)) checks" )"
[ "$fail" -eq 0 ] || exit 1
