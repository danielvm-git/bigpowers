#!/usr/bin/env node
// story: BUG-2026-12-07-setup-renders-at-install
// render-stamp.js — marks a package whose skills were rendered at publish time.
//
// `prepack` renders (sync-skills.sh --distribute-only) and then writes the
// stamp; `postpack` removes it, so only the tarball carries it. setup reads it
// to skip the render: a user install then needs no python3, jq, yq or bash
// adapters. The stamp holds the package version, so a stale stamp left in a
// clone after a version bump does not hide a needed render.
//
// CLI: node render-stamp.js --write | --remove   (cwd-independent: package root)

'use strict';

const fs = require('fs');
const path = require('path');

const STAMP_RELATIVE = path.join('.bigpowers', 'rendered', 'prepacked.json');

function stampPath(root) {
  return path.join(root, STAMP_RELATIVE);
}

function packageVersion(root) {
  return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
}

/** Record that `root` holds skills rendered for its current package version. */
function writeStamp(root) {
  fs.mkdirSync(path.dirname(stampPath(root)), { recursive: true });
  fs.writeFileSync(stampPath(root), `${JSON.stringify({ version: packageVersion(root) })}\n`);
}

function removeStamp(root) {
  fs.rmSync(stampPath(root), { force: true });
}

/** True when the rendered skills under `root` match its package version. */
function isPrerendered(root) {
  try {
    const stamp = JSON.parse(fs.readFileSync(stampPath(root), 'utf8'));
    return stamp.version === packageVersion(root);
  } catch {
    return false;
  }
}

module.exports = { STAMP_RELATIVE, writeStamp, removeStamp, isPrerendered };

if (require.main === module) {
  const root = path.resolve(__dirname, '..', '..');
  const action = process.argv[2];
  if (action === '--write') writeStamp(root);
  else if (action === '--remove') removeStamp(root);
  else {
    process.stderr.write('usage: render-stamp.js --write | --remove\n');
    process.exit(2);
  }
}
