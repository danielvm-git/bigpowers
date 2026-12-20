#!/usr/bin/env node
// story: e44s03
// story: BUG-2026-12-08-tier1-scripts-need-python
'use strict';
/*
 * migrate-bundle — the YAML/JSON work of migrate-version.sh, in Node (was
 * inline python). Migration bundles are OKF markdown files whose front matter
 * holds `transforms:` and `actions_needed:`.
 *
 *   plan <registry> <detected> <installed>     applicable migrations as JSON
 *   describe                                   stdin plan -> "  N. id: title (since v)"
 *   dry-run <migrations-dir>                   stdin plan -> migration list + transforms preview
 *   transforms <bundle>                        one compact JSON transform per line
 *   verifies <bundle>                          one actions_needed[].verify command per line
 *   md-to-yaml <src> <tgt> <heuristic-map>     pull `Key: value` lines from markdown into YAML
 *   substitute <file> <substitutions-json>     literal search/replace, in place
 */

const fs = require('fs');
const path = require('path');
const { yaml, frontmatter, writeFileAtomic } = require('./bp-yaml');

const readStdinJson = () => JSON.parse(fs.readFileSync(0, 'utf8') || '[]');

function plan([registry, detected, installed]) {
  const migrations = [...(frontmatter(registry).migrations || [])]
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  // Plain string comparison of versions, as the Python original did.
  const applicable = migrations
    .map((m) => ({
      id: m.id, file: m.file ?? `${m.id}.okf.md`, since_version: String(m.since_version ?? '0'),
      order: m.order ?? 99, depends_on: m.depends_on ?? [], title: m.title ?? m.id,
    }))
    .filter((m) => m.since_version > detected && m.since_version <= installed);
  return JSON.stringify(applicable);
}

const describe = () => readStdinJson()
  .map((m) => `  ${m.order}. ${m.id}: ${m.title} (since ${m.since_version})`).join('\n');

function previewTransform(t) {
  const action = t.action ?? '?';
  const note = t.note ? ` (${t.note})` : '';
  const get = (k) => t[k] ?? '?';
  switch (action) {
    case 'convert_md_to_yaml':
      return [`  ${action}: ${get('source')} -> ${get('target')}${note}`,
        ...(t.uncertainty || []).map((u) => `    GUESS: ${u.field ?? '?'} - ${u.reason ?? '?'}`)];
    case 'rename_file': case 'move_file': case 'create_file_from_template':
      return [`  ${action}: ${get('source')} -> ${get('target')}${note}`];
    case 'delete_file':
      return [`  ${action}: ${get('path')}${note}`];
    case 'set_yaml_key': case 'rename_yaml_key': case 'delete_yaml_key':
      return [`  ${action}: ${get('file')} ${t.path || t.key || t.old_key || '?'} = ${'value' in t ? String(t.value) : '?'}${note}`];
    default:
      return [`  ${action}${note}`];
  }
}

function dryRun([migrationsDir]) {
  const migrations = readStdinJson();
  const out = migrations.map((m) => {
    const deps = m.depends_on || [];
    return `  [${m.order}] ${m.id}: ${m.title}${deps.length ? ` (depends on: ${deps.join(', ')})` : ''}`;
  });
  out.push('', 'Transforms preview:');
  for (const m of migrations) {
    const bundle = path.join(migrationsDir, m.file);
    if (!fs.existsSync(bundle)) {
      out.push(`  WARN ${m.id}: bundle file not found (${m.file})`);
      continue;
    }
    const fm = frontmatter(bundle);
    out.push('', `  -- ${m.id}: ${m.title} --`);
    for (const t of fm.transforms || []) out.push(...previewTransform(t));
    for (const v of bundleVerifies(fm)) out.push(`  verify: ${v}`);
  }
  return out.join('\n');
}

const transforms = ([bundle]) => (frontmatter(bundle).transforms || []).map((t) => JSON.stringify(t)).join('\n');

/**
 * Verify commands of a bundle: its top-level `verify:` list, plus any
 * object-form `actions_needed[].verify`. Bundles list action names (strings)
 * under actions_needed; reading only that field ran no verify at all, and the
 * Python original crashed on the strings (BUG-2026-12-08-migrate-verify-never-runs).
 */
function bundleVerifies(fm) {
  const top = Array.isArray(fm.verify) ? fm.verify : fm.verify ? [fm.verify] : [];
  const nested = (fm.actions_needed || []).filter((a) => a && typeof a === 'object').map((a) => a.verify);
  return [...top, ...nested].filter(Boolean).map(String);
}

const verifies = ([bundle]) => bundleVerifies(frontmatter(bundle)).join('\n');

function mdToYaml([src, tgt, heuristicMap]) {
  const content = fs.readFileSync(src, 'utf8');
  const result = {};
  for (const [mdKey, yamlKey] of Object.entries(JSON.parse(heuristicMap || '{}'))) {
    const label = mdKey.replace(/:+$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp(`^${label}\\s*[:=]\\s*(.+)$`, 'mi').exec(content);
    if (!m) continue;
    let value = m[1].trim();
    try {
      value = yaml.load(value, { schema: yaml.CORE_SCHEMA }) || value;
    } catch { /* keep the raw text */ }
    const parts = yamlKey.split('.');
    let cur = result;
    for (const p of parts.slice(0, -1)) {
      const needsObject = cur[p] === null || typeof cur[p] !== 'object' || Array.isArray(cur[p]);
      if (needsObject) cur[p] = {};
      cur = cur[p];
    }
    cur[parts[parts.length - 1]] = value;
  }
  fs.mkdirSync(path.dirname(tgt), { recursive: true });
  writeFileAtomic(tgt, result);
  return null;
}

function substitute([file, substitutions]) {
  let content = fs.readFileSync(file, 'utf8');
  for (const [from, to] of Object.entries(JSON.parse(substitutions || '{}'))) content = content.split(from).join(String(to));
  fs.writeFileSync(file, content);
  return null;
}

const COMMANDS = { plan, describe, 'dry-run': dryRun, transforms, verifies, 'md-to-yaml': mdToYaml, substitute };

if (require.main === module) {
  const [command, ...args] = process.argv.slice(2);
  if (!COMMANDS[command]) {
    process.stderr.write(`usage: migrate-bundle <${Object.keys(COMMANDS).join('|')}> …\n`);
    process.exit(2);
  }
  const out = COMMANDS[command](args);
  if (out) process.stdout.write(`${out}\n`);
}

module.exports = COMMANDS;
