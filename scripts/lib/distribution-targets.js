#!/usr/bin/env node
// story: e90s03
'use strict';
/*
 * Validates distribution-targets.yaml (GH #214): one entry and one owner per host, no two
 * hosts on one path, known modes and owners, $HOME-relative paths. Unless --no-installer-check,
 * also checks that every host installGlobal() in scripts/lib/install-helpers.js writes is in
 * the manifest, at a path that host's case block actually uses.
 * Usage: node scripts/lib/distribution-targets.js <repo_root> <manifest> [--no-installer-check]
 */
const fs = require('fs');
const path = require('path');
const { loadYaml } = require('./py-compat');

const MODES = new Set(['skill-links', 'rule-links', 'dir-link', 'file-link']);
const OWNERS = new Set(['install', 'package']);
const INSTALLER_ALIASES = { agy: 'antigravity', kilo: 'kilocode' };

function checkEntries(hosts) {
  const errors = [];
  const ids = new Map();
  const paths = new Map();
  hosts.forEach((h, i) => {
    const where = `hosts[${i}]${h && h.id ? ` (${h.id})` : ''}`;
    if (!h || typeof h !== 'object') return errors.push(`${where}: not a mapping`);
    for (const key of ['id', 'owner', 'path', 'mode']) {
      if (typeof h[key] !== 'string' || !h[key]) errors.push(`${where}: missing ${key}`);
    }
    if (h.mode && !MODES.has(h.mode)) errors.push(`${where}: mode '${h.mode}' not one of ${[...MODES].join(', ')}`);
    if (h.owner && !OWNERS.has(h.owner)) errors.push(`${where}: owner '${h.owner}' not one of ${[...OWNERS].join(', ')}`);
    if (typeof h.path === 'string' && (path.isAbsolute(h.path) || h.path.startsWith('~'))) {
      errors.push(`${where}: path '${h.path}' must be relative to $HOME`);
    }
    if (ids.has(h.id)) errors.push(`${where}: host '${h.id}' listed twice (two owners); first at hosts[${ids.get(h.id)}]`);
    else ids.set(h.id, i);
    if (paths.has(h.path)) errors.push(`${where}: path '${h.path}' already owned by '${paths.get(h.path)}'`);
    else paths.set(h.path, h.id);
  });
  return errors;
}

/** installGlobal's switch → { hostId: [home-relative paths in its case block] }. */
function installerHosts(repoRoot) {
  const src = fs.readFileSync(path.join(repoRoot, 'scripts', 'lib', 'install-helpers.js'), 'utf8');
  const start = src.indexOf('function installGlobal(');
  const body = src.slice(start, src.indexOf('\nfunction ', start + 1));
  const hosts = {};
  for (const block of body.split(/\n\s*case '/).slice(1)) {
    const labels = [/^([a-z]+)'/.exec(block)[1]];
    // Fall-through labels (case 'kilo': case 'kilocode':) share one block.
    const own = block.replace(/^[a-z]+':\s*/, '');
    if (!own.trim()) continue;
    const id = INSTALLER_ALIASES[labels[0]] ?? labels[0];
    const joins = [...own.matchAll(/path\.join\(homeDir,\s*([^)]*)\)/g)]
      .map((m) => [...m[1].matchAll(/'([^']+)'/g)].map((s) => s[1]).join('/'));
    hosts[id] = joins;
  }
  return hosts;
}

function checkInstaller(hosts, repoRoot) {
  const byId = new Map(hosts.map((h) => [h.id, h]));
  return Object.entries(installerHosts(repoRoot)).flatMap(([id, joins]) => {
    const h = byId.get(id);
    if (!h) return [`installer writes host '${id}' but distribution-targets.yaml has no entry for it`];
    return joins.includes(h.path) ? [] : [`host '${id}': manifest path '${h.path}' is not one installGlobal() writes (${joins.join(', ')})`];
  });
}

const [repoRoot, manifestPath, flag] = process.argv.slice(2);
const doc = loadYaml(manifestPath) || {};
const hosts = Array.isArray(doc.hosts) ? doc.hosts : [];
const errors = hosts.length ? checkEntries(hosts) : ['no hosts: list'];
if (!errors.length && flag !== '--no-installer-check') errors.push(...checkInstaller(hosts, repoRoot));

for (const e of errors) console.log(`FAIL: ${e}`);
if (errors.length) process.exit(1);
console.log(`validate-distribution-targets: OK (${hosts.length} hosts, one owner and one path each)`);
