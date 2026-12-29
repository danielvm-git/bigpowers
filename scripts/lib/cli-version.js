// story: BUG-2026-11-03-cli-update-stale-version e95s05
// cli-version.js — read the installed version from disk, never from a require cache.
//
// `bigpowers update` runs `npm install -g bigpowers@latest` inside a *running*
// process. bin/bigpowers.js has already require()d package.json by then, so when
// bin/setup.js (required after the reinstall) reads the same resolved path, Node
// hands back the cached object: the banner printed v2.88.5 while v2.92.0 was what
// had just been installed, and `bigpowers install` — a fresh process — correctly
// reported 2.92.0.
//
// readFileSync always sees the new file, so every user-facing version string goes
// through here.

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

/** package.json's version for the package rooted at `root`, read fresh from disk. */
function packageJsonVersion(root) {
  try {
    const text = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
    return JSON.parse(text).version || 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * The highest release tag (vX.Y.Z, without the v) of the git checkout rooted at `root`, or null.
 *
 * The release publishes without committing back to main (the ruleset requires green checks), so the
 * version committed in package.json is the one of the last commit that changed it and falls behind the
 * last tag (BUG-2026-12-28-recorded-version-behind-tag). Only a root that holds its own .git counts:
 * an installed package under node_modules has none, and `git -C` there would answer with the tags of
 * the user's project, which are not its version.
 */
function lastTagVersion(root) {
  if (!fs.existsSync(path.join(root, '.git'))) return null;
  const r = spawnSync('git', ['-C', root, 'tag', '--list', 'v[0-9]*', '--sort=-v:refname'], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  const tag = r.stdout.split('\n').find((t) => /^v\d+\.\d+\.\d+$/.test(t.trim()));
  return tag ? tag.trim().slice(1) : null;
}

/**
 * Version of the package rooted at `root`: the last release tag inside a git checkout, package.json in an
 * installed package or a checkout with no release tag (a shallow clone). Read fresh from disk.
 */
function readPackageVersion(root) {
  return lastTagVersion(root) || packageJsonVersion(root);
}

module.exports = { readPackageVersion, packageJsonVersion, lastTagVersion };

// node scripts/lib/cli-version.js [root] prints the version, for shell scripts.
if (require.main === module) process.stdout.write(`${readPackageVersion(process.argv[2] || process.cwd())}\n`);
