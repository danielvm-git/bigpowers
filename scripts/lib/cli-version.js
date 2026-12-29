// story: BUG-2026-11-03-cli-update-stale-version
// story: e95s05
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

//
// A git checkout has a second source: the release publishes without committing back to main, so
// package.json there stays behind the last tag (BUG-2026-12-28-recorded-version-behind-tag).
// The newer of the two is reported. package.json wins during a release, before the tag exists.
// Usage from bash: node scripts/lib/cli-version.js <root>

'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const RELEASE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

/** The highest vX.Y.Z tag of the checkout at `root`, without the v; null outside one. */
function lastTagVersion(root) {
  // Only root's own repository: an installed package must not read the user's project tags.
  if (!fs.existsSync(path.join(root, '.git'))) return null;
  try {
    const tags = execFileSync('git', ['-C', root, 'tag', '--list', 'v*', '--sort=-v:refname'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const tag = tags.split('\n').find((t) => RELEASE_TAG.test(t));
    return tag ? tag.slice(1) : null;
  } catch {
    return null;
  }
}

function isNewer(a, b) {
  const [x, y] = [a, b].map((v) => String(v).split(/[.+-]/).slice(0, 3).map(Number));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

/** Version of the package rooted at `root`, read fresh from disk. */
function readPackageVersion(root) {
  let recorded;
  try {
    recorded = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  } catch {
    recorded = undefined;
  }
  const tagged = lastTagVersion(root);
  if (tagged && (!recorded || isNewer(tagged, recorded))) return tagged;
  return recorded || 'unknown';
}

module.exports = { readPackageVersion, lastTagVersion };

if (require.main === module) console.log(readPackageVersion(path.resolve(process.argv[2] || '.')));
