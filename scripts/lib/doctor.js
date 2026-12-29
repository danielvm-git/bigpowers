#!/usr/bin/env node
// story: e50s03
// story: e50s04
// story: e95s04
'use strict';
/*
 * bigpowers doctor — runs every host-integration check, prints one row per check plus a
 * copy-pasteable fix, or JSON with --json. Exit 1 when any check fails; warnings exit 0.
 * Each check returns { status: 'ok' | 'warn' | 'fail' | 'skip', detail, fix? }.
 * Usage: node scripts/lib/doctor.js <bigpowers_root> [--json]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const JSON_OUT = process.argv.includes('--json');
const HOME = process.env.HOME || os.homedir();
// pi-mcp-adapter keys that pi's own mcp.json schema strips (issue #211, ADR-0010).
const ADAPTER_ONLY_KEYS = ['directTools', 'toolExposure'];

function runTool(args, cwd = ROOT) {
  const r = spawnSync(args[0], args.slice(1), { cwd, encoding: 'utf8', env: { ...process.env, HOME } });
  const lines = `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').filter(Boolean);
  return { code: r.status ?? 1, last: lines[lines.length - 1] || '', lines };
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return undefined; }
}

function checkInstallChannels() {
  // Run where the user is: project-level copies are part of the check (e95s04).
  const r = runTool(['bash', path.join(ROOT, 'scripts', 'verify-distribution.sh'), '--strict'], process.cwd());
  if (r.code === 0) return { status: 'ok', detail: r.last };
  const conflict = r.lines.find((l) => l.includes('CONFLICT')) || r.last;
  return { status: 'fail', detail: conflict.trim(),
    fix: 'Run `bigpowers setup --verify` for every path, then keep one copy per host (pi: remove the bigpowers entry from ~/.pi/agent/settings.json or drop pi from setup)' };
}

function checkClaudeSkillLinks() {
  const dir = path.join(HOME, '.claude', 'skills');
  if (!fs.existsSync(dir)) return { status: 'skip', detail: '~/.claude/skills not present' };
  const dangling = fs.readdirSync(dir).filter((n) => {
    const p = path.join(dir, n);
    return fs.lstatSync(p).isSymbolicLink() && !fs.existsSync(p);
  });
  if (!dangling.length) return { status: 'ok', detail: 'no dangling skill links in ~/.claude/skills' };
  return { status: 'fail', detail: `${dangling.length} dangling link(s): ${dangling.slice(0, 5).join(', ')}`,
    fix: 'Re-link the catalog: `bigpowers update` (removed skills disappear, current ones relink)' };
}

function checkFrontmatter() {
  const script = path.join(ROOT, 'scripts', 'validate-skill-yaml.js');
  if (!fs.existsSync(script)) return { status: 'skip', detail: 'validate-skill-yaml.js not shipped' };
  const r = runTool([process.execPath, script]);
  if (r.code === 0) return { status: 'ok', detail: r.last || 'SKILL.md frontmatter valid' };
  return { status: 'fail', detail: r.lines.find((l) => /FAIL|ERROR/.test(l)) || r.last,
    fix: 'Reinstall a clean copy: `npm install -g bigpowers@latest && bigpowers update`' };
}

function mcpPlacementProblems() {
  const problems = [];
  const piMcp = readJson(path.join(HOME, '.pi', 'agent', 'mcp.json'));
  for (const [name, server] of Object.entries(piMcp?.mcpServers || {})) {
    const misplaced = ADAPTER_ONLY_KEYS.filter((k) => server && k in server);
    if (misplaced.length) problems.push(`~/.pi/agent/mcp.json server '${name}' sets ${misplaced.join(', ')}, which pi strips`);
  }
  const projectAdapter = readJson(path.join(process.cwd(), '.pi', 'mcp-adapter.json'));
  if (projectAdapter?.settings && 'projectServers' in projectAdapter.settings) {
    problems.push('.pi/mcp-adapter.json sets settings.projectServers, which the adapter only reads from ~/.pi/agent/mcp-adapter.json');
  }
  return problems;
}

function checkMcpPlacement() {
  const problems = mcpPlacementProblems();
  if (!problems.length) return { status: 'ok', detail: 'MCP keys sit in the files that read them' };
  return { status: 'warn', detail: problems.join('; '),
    fix: 'Move directTools/toolExposure to ~/.pi/agent/mcp-adapter.json and settings.projectServers to the user-global adapter file (docs/references/bigpowers-mcp.md)' };
}

const CHECKS = [
  ['install-channels', checkInstallChannels],
  ['claude-skill-links', checkClaudeSkillLinks],
  ['skill-frontmatter', checkFrontmatter],
  ['mcp-placement', checkMcpPlacement],
];

function runChecks() {
  return CHECKS.map(([name, fn]) => {
    try { return { name, ...fn() }; } catch (e) { return { name, status: 'fail', detail: `check crashed: ${e.message}` }; }
  });
}

function printTable(results) {
  const icon = { ok: 'ok  ', warn: 'WARN', fail: 'FAIL', skip: 'skip' };
  console.log('bigpowers doctor');
  for (const r of results) {
    console.log(`  ${icon[r.status]}  ${r.name.padEnd(20)} ${r.detail}`);
    if (r.fix && r.status !== 'ok') console.log(`        fix: ${r.fix}`);
  }
  const failed = results.filter((r) => r.status === 'fail').length;
  console.log(failed ? `doctor: ${failed} check(s) failed` : 'doctor: no failures');
}

const results = runChecks();
if (JSON_OUT) console.log(JSON.stringify({ root: ROOT, checks: results }, null, 2));
else printTable(results);
process.exit(results.some((r) => r.status === 'fail') ? 1 : 0);
