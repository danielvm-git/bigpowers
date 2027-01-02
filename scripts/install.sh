#!/usr/bin/env bash
# story: e45s16
# story: e60s01
# story: e63
# story: e64s02
# story: e74s02
# story: e71s02
# story: e62s02
# story: e73s02
# story: e70s02
# story: e67s02
# story: e66s02
# story: e72s02
# story: e68s02
# story: e65s02
# story: e90s04
# story: e90s05
# install.sh — global symlink install for bigpowers skills
#
# Supported tools:
#   Claude Code  → ~/.claude/skills/<name>/ (one symlink per skill)
#   Gemini CLI   → ~/.gemini/extensions/bigpowers/ (one dir symlink)
#   pi           → ~/.pi/agent/skills/<name>/ (one symlink per skill)
#   Hermes Agent → ~/.hermes/skills/<name>/ (symlink rendered .hermes/skills/)
#   ZCode        → ~/.zcode/skills/<name>/ (symlink rendered .zcode/skills/)
#   MiMo Code    → ~/.mimocode/skills/<name>/ (symlink rendered .mimocode/skills/)
#   Mistral Vibe → ~/.vibe/skills/<name>/ (symlink rendered .vibe/skills/)
# story: e100s02
#   Antigravity  → ~/.gemini/config/plugins/bigpowers (native plugin; Gemini CLI uses ~/.gemini/extensions/)
#   Cursor       → ~/.cursor/rules/ (one dir symlink; per-project note printed)
#
# The hosts and their order come from distribution-targets.yaml (owner: install), the
# same manifest bin/setup.js reads (e90s04). BIGPOWERS_DISTRIBUTION_TARGETS overrides it.
#
# Usage:
#   ./scripts/install.sh              # install
#   ./scripts/install.sh --dry-run   # show what would be linked
#   ./scripts/install.sh --uninstall # remove all managed symlinks
set -euo pipefail

# SKILLS_ROOT: use skills/ subdirectory when it exists, fall back to repo root
source "$(dirname "${BASH_SOURCE[0]}")/lib/skill-common.sh"
resolve_repo_root

DRY_RUN=false
UNINSTALL=false
VERIFY=false

for arg in "$@"; do
  case "$arg" in
    --dry-run)   DRY_RUN=true ;;
    --uninstall) UNINSTALL=true ;;
    --verify)    VERIFY=true ;;
    *) echo "Unknown flag: $arg" >&2; exit 1 ;;
  esac
done

export DRY_RUN

if $VERIFY; then
  # story: BUG-2026-11-06-install-multi-channel-collisions (#208)
  # Report when more than one channel owns the same host instead of installing.
  bash "$REPO_ROOT/scripts/verify-distribution.sh" --strict
  exit $?
fi

# ── helpers ──────────────────────────────────────────────────────────────────

run() {
  if $DRY_RUN; then
    echo "  [dry-run] $*"
  else
    "$@"
  fi
}

link() {
  local src="$1" dst="$2"
  local dst_dir; dst_dir="$(dirname "$dst")"
  run mkdir -p "$dst_dir"
  run ln -sfn "$src" "$dst"
  echo "  linked: $dst → $src"
  $DRY_RUN || bp_manifest_add "$dst" "$src"
}

# Count of entries removed this run, for the end-of-run summary.
BP_UNINSTALL_REMOVED=0

unlink_if_managed() {
  local dst="$1" src_prefix="$2"
  local target
  # Resolve symlink chains to the real file/dir, then accept the entry when it
  # lives under either the current repo or a node_modules/bigpowers install.
  target="$(bp_target_managed "$dst")" || return 0
  [[ -n "$target" ]] || return 0
  run rm -f "$dst"
  echo "  removed: $dst"
  bp_manifest_remove "$dst"
  BP_UNINSTALL_REMOVED=$((BP_UNINSTALL_REMOVED + 1))
}

# Per-target install/uninstall functions (extracted for file-size cap)
_INSTALL_LIB="$(dirname "${BASH_SOURCE[0]}")/lib"
# shellcheck source=lib/install-manifest.sh
source "$_INSTALL_LIB/install-manifest.sh"
source "$_INSTALL_LIB/install-targets-a.sh"
source "$_INSTALL_LIB/install-targets-b.sh"
source "$_INSTALL_LIB/install-targets-c.sh"
source "$_INSTALL_LIB/install-targets-d.sh"

# ── hosts from distribution-targets.yaml (e90s04) ────────────────────────────

# Manifest host id → install_/uninstall_ function suffix.
bp_host_fn() {
  case "$1" in
    antigravity) echo agy ;;
    *) echo "$1" ;;
  esac
}

BP_DIST_TARGETS="${BIGPOWERS_DISTRIBUTION_TARGETS:-$REPO_ROOT/distribution-targets.yaml}"
BP_HOSTS=()
while IFS= read -r host; do
  [[ -n "$host" ]] && BP_HOSTS+=("$host")
done < <(node "$REPO_ROOT/scripts/lib/distribution-targets.js" "$REPO_ROOT" "$BP_DIST_TARGETS" --list-install)
[[ ${#BP_HOSTS[@]} -gt 0 ]] || { echo "install.sh: no install-owned hosts in $BP_DIST_TARGETS" >&2; exit 1; }
for host in "${BP_HOSTS[@]}"; do
  fn="$(bp_host_fn "$host")"
  if ! declare -F "install_$fn" >/dev/null || ! declare -F "uninstall_$fn" >/dev/null; then
    echo "install.sh: distribution-targets.yaml lists host '$host' but install.sh has no installer for it" >&2
    exit 1
  fi
done

# ── main ──────────────────────────────────────────────────────────────────────

echo "bigpowers install.sh — REPO: $REPO_ROOT"
$DRY_RUN && echo "(dry-run mode — no changes written)"
$UNINSTALL && echo "(uninstall mode)"

if $UNINSTALL; then
  for host in "${BP_HOSTS[@]}"; do "uninstall_$(bp_host_fn "$host")"; done
  bp_manifest_replay_cleanup
  echo ""
  echo "bigpowers uninstalled ($BP_UNINSTALL_REMOVED entr$([ "$BP_UNINSTALL_REMOVED" -eq 1 ] && echo y || echo ies) removed)."
else
  for host in "${BP_HOSTS[@]}"; do
    echo "bigpowers install host: $host"
    "install_$(bp_host_fn "$host")"
  done
  echo ""
  echo "bigpowers installed. Future updates:"
  if [[ -d "$REPO_ROOT/.git" ]]; then
    echo "  git pull && ./scripts/sync-skills.sh"
  else
    echo "  npm update -g bigpowers && bigpowers update"
  fi
fi
