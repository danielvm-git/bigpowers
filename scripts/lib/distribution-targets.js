#!/usr/bin/env node
// story: e90s03
// story: e90s04
// story: e90s05
'use strict';
/*
 * Validates distribution-targets.yaml (GH #214): one entry and one owner per host, no two
 * hosts on one path, known modes and owners, $HOME-relative paths. Unless --no-installer-check,
 * also checks that every host installGlobal() in scripts/lib/install-helpers.js writes is in
 * the manifest, at a path that host's case block actually uses.
 * Usage: node scripts/lib/distribution-targets.js <repo_root> <manifest> [--no-installer-check]
 *        node scripts/lib/distribution-targets.js <repo_root> <manifest> --list-install
 * As a module it is the one source of host targets for install.sh, bin/setup.js and
 * sync-skills.sh (e90s04). BIGPOWERS_DISTRIBUTION_TARGETS overrides the manifest path.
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

function manifestPath(repoRoot) {
  return process.env.BIGPOWERS_DISTRIBUTION_TARGETS || path.join(repoRoot, 'distribution-targets.yaml');
}

function loadHosts(file) {
  const doc = loadYaml(file) || {};
  return Array.isArray(doc.hosts) ? doc.hosts : [];
}

/** Hosts bigpowers setup / install.sh install (owner: install), in manifest order. */
function installHosts(repoRoot) {
  return loadHosts(manifestPath(repoRoot)).filter((h) => h.owner === 'install');
}

/** setup's view of a tool id (aliases agy, kilo): its manifest host and shown path, or null. */
function setupTarget(repoRoot, toolId) {
  const id = INSTALLER_ALIASES[toolId] ?? toolId;
  const host = installHosts(repoRoot).find((h) => h.id === id);
  return host ? { host, globalPath: `~/${host.path}` } : null;
}

/** e90s05: the host's other channel, when one already loads bigpowers; else null. */
function otherChannel(toolId, homeDir) {
  if (toolId !== 'pi') return null;
  const settings = path.join(homeDir, '.pi', 'agent', 'settings.json');
  if (!fs.existsSync(settings) || !fs.readFileSync(settings, 'utf8').includes('bigpowers')) return null;
  return `pi already loads bigpowers through its package setting (${settings}); `
    + 'remove that entry to let setup own ~/.pi/agent/skills, or keep the package and leave pi out of setup';
}

module.exports = { manifestPath, loadHosts, installHosts, setupTarget, otherChannel, INSTALLER_ALIASES };

function main(argv) {
  const [repoRoot, file, flag] = argv;
  const hosts = loadHosts(file);
  if (flag === '--list-install') {
    for (const h of hosts.filter((x) => x.owner === 'install')) console.log(h.id);
    return 0;
  }
  const errors = hosts.length ? checkEntries(hosts) : ['no hosts: list'];
  if (!errors.length && flag !== '--no-installer-check') errors.push(...checkInstaller(hosts, repoRoot));
  for (const e of errors) console.log(`FAIL: ${e}`);
  if (errors.length) return 1;
  console.log(`validate-distribution-targets: OK (${hosts.length} hosts, one owner and one path each)`);
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
