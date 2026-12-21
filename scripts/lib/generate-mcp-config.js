#!/usr/bin/env node
// story: e52s03
'use strict';
/*
 * Projects .bigpowers/mcp.profile.yaml to host files (ADR-0010):
 *   project .mcp.json        — servers whose hosts include omp or claude (launch spec only)
 *   project .pi/mcp-adapter.json — pi-mcp-adapter-only keys, when a server declares any
 * Never writes pi's own mcp.json or any settings.* key. --check exits 1 when a file would change.
 * Usage: node scripts/lib/generate-mcp-config.js <root> [--check]
 */
const fs = require('fs');
const path = require('path');
const { loadYaml } = require('./py-compat');

const MCP_JSON_HOSTS = new Set(['omp', 'claude']);
const KNOWN_HOSTS = new Set([...MCP_JSON_HOSTS]);
const LAUNCH_KEYS = ['command', 'args', 'cwd', 'env'];

function refuse(msg) {
  console.error(`generate-mcp-config: ${msg}`);
  process.exit(2);
}

function checkServer(name, s) {
  if (!s || typeof s.command !== 'string') refuse(`server '${name}' needs a command`);
  const hosts = Array.isArray(s.hosts) ? s.hosts : [];
  const unknown = hosts.filter((h) => !KNOWN_HOSTS.has(h));
  if (unknown.length) refuse(`server '${name}' names unknown host(s) ${unknown.join(', ')}; known: ${[...KNOWN_HOSTS].join(', ')}`);
  // Claude Code project scope leaves an unset ${VAR} literal (#168): every reference needs a `:-` default.
  const bare = JSON.stringify(LAUNCH_KEYS.map((k) => s[k])).match(/\$\{[A-Za-z_][A-Za-z0-9_]*\}/g);
  if (bare) refuse(`server '${name}' uses ${bare[0]} without a ':-' default (#168)`);
  if (JSON.stringify(s).includes('workspaceFolder')) refuse(`server '${name}' uses workspaceFolder, which breaks OMP spawn (#123)`);
}

function project(profile) {
  if ('settings' in profile) refuse('profile must not set settings: (settings.projectServers is the user\'s choice, ADR-0010)');
  const servers = profile.servers && typeof profile.servers === 'object' ? profile.servers : refuse('profile has no servers:');
  const mcp = {};
  const adapter = {};
  for (const [name, s] of Object.entries(servers)) {
    checkServer(name, s);
    if ((s.hosts || []).some((h) => MCP_JSON_HOSTS.has(h))) {
      mcp[name] = Object.fromEntries(LAUNCH_KEYS.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]));
    }
    if (s.adapter && Object.keys(s.adapter).length) adapter[name] = s.adapter;
  }
  const files = { '.mcp.json': { mcpServers: mcp } };
  if (Object.keys(adapter).length) files[path.join('.pi', 'mcp-adapter.json')] = { mcpServers: adapter };
  return files;
}

const [root, flag] = process.argv.slice(2);
const profilePath = path.join(root, '.bigpowers', 'mcp.profile.yaml');
if (!fs.existsSync(profilePath)) refuse(`profile not found: ${profilePath}`);
const files = project(loadYaml(profilePath) || {});

let drift = 0;
for (const [rel, doc] of Object.entries(files)) {
  const target = path.join(root, rel);
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
  if (current === text) { console.log(`unchanged: ${rel}`); continue; }
  drift++;
  if (flag === '--check') { console.log(`DRIFT: ${rel} differs from .bigpowers/mcp.profile.yaml — run bash scripts/generate-mcp-config.sh`); continue; }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  console.log(`wrote: ${rel}`);
}
process.exit(flag === '--check' && drift ? 1 : 0);
