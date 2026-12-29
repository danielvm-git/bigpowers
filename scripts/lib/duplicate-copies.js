#!/usr/bin/env node
// story: e95s04
'use strict';
/*
 * Reports a host that loads two different bigpowers copies of the same thing: the path it owns in
 * distribution-targets.yaml and the project-level path under the current directory (GH #214).
 * Two links to one real file are one copy. Prints "CONFLICT:" lines and each path; the caller
 * (scripts/verify-distribution.sh) counts them.
 * Usage: node scripts/lib/duplicate-copies.js <bigpowers_root> [project_dir]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadHosts, manifestPath } = require('./distribution-targets');

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const PROJECT = path.resolve(process.argv[3] || process.cwd());
const HOME = process.env.HOME || os.homedir();

// Project-level paths that differ from the $HOME one (installLocal in install-helpers.js).
const PROJECT_PATHS = {
  antigravity: ['.agents/skills'],
  opencode: ['.opencode/skills'],
  windsurf: ['.windsurf/rules'],
  // pi also scans the .agents roots (#208).
  pi: ['.pi/skills', '.agents/skills'],
};
const EXTRA_HOME_PATHS = { pi: ['.agents/skills'] };
const WHOLE_CATALOG = new Set(['dir-link', 'file-link']);

function realPath(p) {
  try { return fs.realpathSync(p); } catch { return null; }
}

function isBigpowers(real) {
  return real === ROOT || real.startsWith(realPath(ROOT) + path.sep) || real.split(path.sep).includes('bigpowers');
}

/** The bigpowers entries one root holds: [{ key, at, real }]. */
function entries(root, mode) {
  if (!fs.existsSync(root)) return [];
  const whole = WHOLE_CATALOG.has(mode);
  const paths = whole || !fs.statSync(root).isDirectory() ? [root]
    : fs.readdirSync(root).map((n) => path.join(root, n));
  return paths.flatMap((at) => {
    const real = realPath(at);
    return real && isBigpowers(real) ? [{ key: whole ? 'the catalog' : path.basename(at), at, real }] : [];
  });
}

function hostRoots(host) {
  const home = [host.path, ...(EXTRA_HOME_PATHS[host.id] || [])].map((p) => path.join(HOME, p));
  const project = (PROJECT_PATHS[host.id] || [host.path]).map((p) => path.join(PROJECT, p));
  return [...new Set([...home, ...project])];
}

/** { key: [paths] } for every entry the host sees as two or more different real files. */
function duplicates(host) {
  const seen = new Map();
  for (const root of hostRoots(host)) {
    for (const e of entries(root, host.mode)) {
      if (!seen.has(e.key)) seen.set(e.key, new Map());
      if (!seen.get(e.key).has(e.real)) seen.get(e.key).set(e.real, e.at);
    }
  }
  return [...seen].filter(([, copies]) => copies.size > 1).map(([key, copies]) => [key, [...copies.values()]]);
}

let found = 0;
for (const host of loadHosts(manifestPath(ROOT))) {
  const dups = duplicates(host);
  if (!dups.length) continue;
  found += 1;
  console.log(`  CONFLICT: ${host.id} has duplicate copies of ${dups.length} entr${dups.length > 1 ? 'ies' : 'y'}`);
  for (const [key, paths] of dups) console.log(`    ${key}: ${paths.join('  and  ')}`);
}
if (!found) console.log('  ok: no duplicate copies for any host');
