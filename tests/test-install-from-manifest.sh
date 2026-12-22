#!/usr/bin/env bash
# story: e90s04
# story: e90s05
# The three install paths read their hosts from distribution-targets.yaml, and setup
# owns one channel per host:
#   - setup's supported tools and their shown paths come from the manifest (e90s04)
#   - install.sh installs exactly the manifest's install-owned hosts, and refuses a
#     host it has no installer for (e90s04)
#   - sync-skills.sh refuses a manifest that drifts from the installer (e90s04)
#   - installing pi refuses while pi's package setting already loads bigpowers, and
#     links nothing (e90s05)
#   - setup refuses a host whose manifest owner is its package manager (e90s05)
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DT="$REPO_ROOT/scripts/lib/distribution-targets.js"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILURES=0
pass() { echo "ok  : $1"; }
fail() { echo "FAIL: $1"; FAILURES=$((FAILURES + 1)); }

# ── e90s04: setup's catalogue comes from the manifest ───────────────────────
out=$(node -e '
  const dt = require(process.argv[1]);
  const root = process.argv[2];
  const hosts = dt.installHosts(root);
  const errs = [];
  for (const h of hosts) {
    const s = dt.setupTarget(root, h.id);
    if (!s || s.globalPath !== "~/" + h.path) errs.push(h.id);
  }
  for (const alias of ["agy", "kilo"]) if (!dt.setupTarget(root, alias)) errs.push(alias);
  if (dt.setupTarget(root, "augment")) errs.push("augment should be unsupported");
  console.log(errs.length ? "bad:" + errs.join(",") : "good:" + hosts.length);
' "$DT" "$REPO_ROOT")
case "$out" in
  good:*) pass "every install-owned host resolves to its manifest path (${out#good:} hosts, aliases agy/kilo)" ;;
  *) fail "setupTarget disagrees with the manifest: $out" ;;
esac

# ── e90s04: install.sh installs the manifest's hosts, in manifest order ─────
mkdir -p "$TMP/home"
want=$(node "$DT" "$REPO_ROOT" "$REPO_ROOT/distribution-targets.yaml" --list-install | tr '\n' ' ')
got=$(HOME="$TMP/home" bash "$REPO_ROOT/scripts/install.sh" --dry-run 2>/dev/null \
  | sed -n 's/^bigpowers install host: //p' | tr '\n' ' ')
if [ -n "$want" ] && [ "$want" = "$got" ]; then
  pass "install.sh --dry-run walks the manifest hosts: $got"
else
  fail "install.sh hosts '$got' != manifest '$want'"
fi

# A real install records its links in ~/.bigpowers/install-manifest.json and leaves
# distribution-targets.yaml alone (install.sh once reused install-manifest.sh's variable).
before=$(cksum < "$REPO_ROOT/distribution-targets.yaml")
mkdir -p "$TMP/realhome"
HOME="$TMP/realhome" bash "$REPO_ROOT/scripts/install.sh" >/dev/null 2>&1 || true
if [ "$before" = "$(cksum < "$REPO_ROOT/distribution-targets.yaml")" ] \
  && [ ! -e "$REPO_ROOT/distribution-targets.yaml.fallback" ] && [ ! -e "$REPO_ROOT/distribution-targets.yaml.tmp" ] \
  && { [ -s "$TMP/realhome/.bigpowers/install-manifest.json" ] || [ -s "$TMP/realhome/.bigpowers/install-manifest.json.fallback" ]; }; then
  pass "a real install records links under ~/.bigpowers and leaves distribution-targets.yaml untouched"
else
  fail "a real install touched distribution-targets.yaml or recorded no links"
fi

cat > "$TMP/unknown.yaml" <<'EOF'
version: 1
hosts:
  - {id: claude, owner: install, path: .claude/skills, mode: skill-links}
  - {id: nosuchhost, owner: install, path: .nosuchhost/skills, mode: skill-links}
EOF
if HOME="$TMP/home" BIGPOWERS_DISTRIBUTION_TARGETS="$TMP/unknown.yaml" \
  bash "$REPO_ROOT/scripts/install.sh" --dry-run >"$TMP/unknown.out" 2>&1; then
  fail "install.sh accepted a manifest host with no installer"
elif grep -q "nosuchhost" "$TMP/unknown.out"; then
  pass "install.sh refuses a manifest host it has no installer for"
else
  fail "install.sh failed without naming the unknown host"
fi

# ── e90s04: sync-skills.sh refuses a drifted manifest ───────────────────────
cat > "$TMP/drift.yaml" <<'EOF'
version: 1
hosts:
  - {id: claude, owner: install, path: .claude/elsewhere, mode: skill-links}
EOF
if BIGPOWERS_DISTRIBUTION_TARGETS="$TMP/drift.yaml" \
  bash "$REPO_ROOT/scripts/sync-skills.sh" --distribute-only >"$TMP/drift.out" 2>&1; then
  fail "sync-skills.sh accepted a manifest that drifts from the installer"
elif grep -q "distribution-targets" "$TMP/drift.out"; then
  pass "sync-skills.sh refuses a manifest that drifts from the installer"
else
  fail "sync-skills.sh failed without naming the manifest"
fi

# ── e90s05: pi refuses a second channel ─────────────────────────────────────
mkdir -p "$TMP/pihome/.pi/agent"
printf '{ "packages": ["npm:bigpowers"] }\n' > "$TMP/pihome/.pi/agent/settings.json"
res=$(HOME="$TMP/pihome" node -e '
  const { installGlobal } = require(process.argv[1]);
  try { installGlobal({ id: "pi" }, process.argv[2]); console.log("installed"); }
  catch (e) { console.log("refused:" + e.message); }
' "$REPO_ROOT/scripts/lib/install-helpers.js" "$REPO_ROOT")
case "$res" in
  refused:*settings.json*)
    if [ -e "$TMP/pihome/.pi/agent/skills" ] && [ -n "$(ls -A "$TMP/pihome/.pi/agent/skills")" ]; then
      fail "pi refused but still linked skills"
    else
      pass "pi install refuses while pi's package setting loads bigpowers"
    fi ;;
  *) fail "pi install did not refuse a second channel: $res" ;;
esac

mkdir -p "$TMP/pihome2"
res=$(HOME="$TMP/pihome2" node -e '
  const { installGlobal } = require(process.argv[1]);
  try { installGlobal({ id: "pi" }, process.argv[2]); console.log("installed"); }
  catch (e) { console.log("refused:" + e.message); }
' "$REPO_ROOT/scripts/lib/install-helpers.js" "$REPO_ROOT")
if [ "$res" = "installed" ] && [ -n "$(ls -A "$TMP/pihome2/.pi/agent/skills")" ]; then
  pass "pi installs normally with no package channel"
else
  fail "pi install without a package channel: $res"
fi

HOME="$TMP/pihome" bash "$REPO_ROOT/scripts/install.sh" --dry-run >"$TMP/pi-install.out" 2>&1 || true
if grep -q "pi: refused" "$TMP/pi-install.out"; then
  pass "install.sh skips pi while pi's package setting loads bigpowers"
else
  fail "install.sh did not refuse pi's second channel"
fi

# ── e90s05: a package-owned host is not setup's to install ──────────────────
cat > "$TMP/pkg.yaml" <<'EOF'
version: 1
hosts:
  - {id: pi, owner: package, path: .pi/agent/skills, mode: skill-links}
EOF
res=$(BIGPOWERS_DISTRIBUTION_TARGETS="$TMP/pkg.yaml" node -e '
  const dt = require(process.argv[1]);
  console.log(dt.setupTarget(process.argv[2], "pi") ? "offered" : "refused");
' "$DT" "$REPO_ROOT")
[ "$res" = "refused" ] && pass "setup does not offer a host its package manager owns" \
  || fail "setup offered a package-owned host"

echo ""
[ "$FAILURES" -eq 0 ] && { echo "OK: install-from-manifest ($0)"; exit 0; }
echo "$FAILURES failure(s)"; exit 1
