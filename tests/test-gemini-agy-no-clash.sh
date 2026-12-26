#!/usr/bin/env bash
# story: BUG-2026-12-20-gemini-agy-install-path-clash
# Regression test: Gemini CLI and Antigravity must not share an install path.
#
# Gemini CLI loads extensions from ~/.gemini/extensions/<name> (gemini-extension.json).
# Antigravity loads plugins from ~/.gemini/config/plugins/<name> (plugin.json).
# Both installers used ~/.gemini/config/plugins/bigpowers, so the last one installed
# won and uninstalling either removed the other's link.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pass=0; fail=0
ok()  { printf 'ok   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf 'FAIL %s\n' "$1"; fail=$((fail + 1)); }

TMP_HOME="$(mktemp -d)"
trap 'rm -rf "$TMP_HOME"' EXIT

GEM_SRC="$REPO_ROOT/.gemini/extensions/bigpowers"
AGY_SRC="$REPO_ROOT/.bigpowers/rendered/antigravity"
GEM_DST="$TMP_HOME/.gemini/extensions/bigpowers"
AGY_DST="$TMP_HOME/.gemini/config/plugins/bigpowers"

[[ -d "$GEM_SRC" && -d "$AGY_SRC" ]] || { echo "skip: run scripts/sync-skills.sh first"; exit 0; }

js() { HOME="$TMP_HOME" node -e "const h=require('$REPO_ROOT/scripts/lib/install-helpers'); $1" 2>/dev/null || true; }
target() { [[ -L "$1" ]] && readlink "$1" || echo "(none)"; }

# T1 — both installed: each host keeps its own link.
js "h.installGlobal({id:'gemini'},'$REPO_ROOT'); h.installGlobal({id:'antigravity'},'$REPO_ROOT');"
if [[ "$(target "$GEM_DST")" == "$GEM_SRC" && "$(target "$AGY_DST")" == "$AGY_SRC" ]]; then
  ok "T1 Gemini -> ~/.gemini/extensions/bigpowers, Antigravity -> ~/.gemini/config/plugins/bigpowers"
else
  bad "T1 gemini='$(target "$GEM_DST")' agy='$(target "$AGY_DST")'"
fi

# T2 — uninstalling Gemini leaves Antigravity installed, and the reverse.
js "h.uninstallTool('gemini','$REPO_ROOT');"
if [[ "$(target "$AGY_DST")" == "$AGY_SRC" && ! -L "$GEM_DST" ]]; then
  ok "T2 uninstall gemini keeps the Antigravity plugin"
else
  bad "T2 after uninstall gemini: gemini='$(target "$GEM_DST")' agy='$(target "$AGY_DST")'"
fi
js "h.installGlobal({id:'gemini'},'$REPO_ROOT'); h.uninstallTool('antigravity','$REPO_ROOT');"
if [[ "$(target "$GEM_DST")" == "$GEM_SRC" && ! -L "$AGY_DST" ]]; then
  ok "T3 uninstall antigravity keeps the Gemini extension"
else
  bad "T3 after uninstall antigravity: gemini='$(target "$GEM_DST")' agy='$(target "$AGY_DST")'"
fi
js "h.uninstallTool('gemini','$REPO_ROOT');"

# T4 — migration: an old Gemini install left a link at the Antigravity path.
rm -rf "$TMP_HOME/.gemini"; mkdir -p "$TMP_HOME/.gemini/config/plugins"
ln -s "$GEM_SRC" "$AGY_DST"
js "h.installGlobal({id:'gemini'},'$REPO_ROOT');"
if [[ "$(target "$GEM_DST")" == "$GEM_SRC" && ! -L "$AGY_DST" ]]; then
  ok "T4 gemini install removes its own legacy link from the Antigravity path"
else
  bad "T4 gemini='$(target "$GEM_DST")' legacy='$(target "$AGY_DST")'"
fi

# T5 — migration must not remove an Antigravity link or a user-owned plugin.
js "h.installGlobal({id:'antigravity'},'$REPO_ROOT'); h.installGlobal({id:'gemini'},'$REPO_ROOT');"
if [[ "$(target "$AGY_DST")" == "$AGY_SRC" ]]; then
  ok "T5 gemini install leaves the Antigravity link alone"
else
  bad "T5 gemini install clobbered Antigravity: '$(target "$AGY_DST")'"
fi

# T6 — install.sh --dry-run names two distinct destinations.
DRY="$(HOME="$TMP_HOME" bash "$REPO_ROOT/scripts/install.sh" --dry-run 2>&1 || true)"
if grep -Fq "Gemini CLI → $TMP_HOME/.gemini/extensions/bigpowers" <<<"$DRY" \
  && grep -Fq "Antigravity CLI → $TMP_HOME/.gemini/config/plugins/bigpowers" <<<"$DRY"; then
  ok "T6 install.sh --dry-run shows two distinct destinations"
else
  bad "T6 install.sh --dry-run destinations: $(grep -E '^(Gemini|Antigravity) CLI' <<<"$DRY" | tr '\n' ';')"
fi

# T7 — the setup menu advertises distinct global paths for the two hosts.
# e90s04: the paths come from distribution-targets.yaml via scripts/lib/setup-catalogue.js.
hint_for() {
  node -e 'const t=require(process.argv[1]).setupCatalogue(process.argv[2]).TOOLS.find((x)=>x.id===process.argv[3]);console.log(t?t.globalPath:"")' \
    "$REPO_ROOT/scripts/lib/setup-catalogue.js" "$REPO_ROOT" "$1"
}
GEM_HINT=$(hint_for gemini)
AGY_HINT=$(hint_for antigravity)
if [[ -n "$GEM_HINT" && "$GEM_HINT" != "$AGY_HINT" ]]; then
  ok "T7 setup globalPath differs: gemini '$GEM_HINT' vs antigravity '$AGY_HINT'"
else
  bad "T7 setup globalPath clash or missing: gemini='$GEM_HINT' agy='$AGY_HINT'"
fi

printf '\n%s\n' "$( [ "$fail" -eq 0 ] && echo "PASS: $pass/$((pass + fail)) gemini/agy path checks" || echo "FAIL: $fail of $((pass + fail)) checks" )"
[ "$fail" -eq 0 ] || exit 1
