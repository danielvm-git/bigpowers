---
bug_id: BUG-2026-12-20-gemini-agy-install-path-clash
status: resolved
severity: medium
scope: installer
title: Gemini CLI and Antigravity install to the same path, ~/.gemini/config/plugins/bigpowers
---

# BUG-2026-12-20-gemini-agy-install-path-clash

## Symptom
With both hosts selected, `~/.gemini/config/plugins/bigpowers` is one symlink that two
installers write. The last installer wins: after Gemini then Antigravity the link points at the
Antigravity plugin, and after Antigravity then Gemini it points at the Gemini extension.
Uninstalling either host removes the link, so the other host loses its install too.

Found while validating `BUG-2026-11-26-agy-plugin-install`, whose tests all passed because none
of them installed both hosts.

## Root Cause
`BUG-2026-11-26-agy-plugin-install` moved Antigravity to `~/.gemini/config/plugins/bigpowers`,
which is where Antigravity discovers plugins. The Gemini installer already pointed at the same
path (a34bfc94), and the agy comments called the two "separate" without checking.

Gemini CLI does not load from `config/plugins`. Its docs say it loads extensions from
`~/.gemini/extensions`, each with a `gemini-extension.json` at its root. So Gemini was the host
on the wrong path.

Confirmed with Gemini CLI 0.66.0 in a temporary home: `gemini extensions list` shows bigpowers when
the link is in `~/.gemini/extensions`, and "No extensions installed" when it is in
`~/.gemini/config/plugins`.

## Fix
- Gemini installs to `~/.gemini/extensions/bigpowers` (shell `install_gemini`, JS `installGlobal`
  and `uninstallTool`, `bin/setup.js` hint). Antigravity keeps `~/.gemini/config/plugins/bigpowers`.
- Migration: Gemini install and uninstall remove a link at the old path only when it points
  exactly at Gemini's own source (`.gemini/extensions/bigpowers`). An Antigravity link or a
  user-owned plugin there is left alone.
- `scripts/check-host-artifacts.sh` checked one combined "gemini/antigravity" plugin at the
  Antigravity path. It now checks each host's own manifest and skill tree.

## Regression tests
- `tests/test-gemini-agy-no-clash.sh`, registered as the `gemini-agy-no-clash` golden gate:
  both hosts coexist, each uninstall leaves the other, legacy-link migration, distinct
  `install.sh --dry-run` destinations and distinct setup hints. It failed before the fix.
- `tests/test-host-artifacts.sh` gained T4b (Gemini extension version drift).

## Not changed
- Local (workspace) installs: Gemini already links `<cwd>/.gemini/extensions/bigpowers`.
- Gemini's `extension-enablement` state, if a user relies on it, is not touched. The extension
  is installed as a symlink, as before.

## Verify
- `bash tests/test-gemini-agy-no-clash.sh`
- `bash tests/test-agy-plugin-install.sh`
- `bash tests/test-host-artifacts.sh`
- `bash scripts/verify-install.sh`
- `bash scripts/run-verification-gates.sh`
