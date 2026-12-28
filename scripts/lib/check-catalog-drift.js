#!/usr/bin/env node
// story: e54s02
// story: e83s04
'use strict';
/*
 * check-catalog-drift — logic for check-catalog-drift.sh. Compares the live skill catalog against the
 * frozen baseline and prints one WARNING line per addition, removal or structural change.
 * Port of check-catalog-drift.py.   Usage: check-catalog-drift.js <baseline.yaml> <skills-root>
 */

const fs = require('fs');
const path = require('path');
const { yaml } = require('./bp-yaml');
const { PY_WS, pyStrip, pySplitlines, pyStr, pyRepr } = require('./py-compat');

const EXCEPTION_MARKER = 'freeze-exception';
const FIELDS = ['phase', 'effort', 'model'];
const FRONTMATTER_RE = /(?<![^\n])---\n([\s\S]*?)\n---/;
const FIELD_RE = new RegExp(`^(phase|effort|model):[${PY_WS}]*([^\\n]+)$`);

const readText = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

const hasException = (skillMd) => isFile(skillMd) && readText(skillMd).includes(EXCEPTION_MARKER);

/** phase, effort and model from a skill's front matter: simple `key: value` lines only. */
function parseLive(skillMd) {
  const fm = FRONTMATTER_RE.exec(readText(skillMd));
  const fields = {};
  if (!fm) return fields;
  for (const line of pySplitlines(fm[1])) {
    const tier = /\bbigpowers-effort:\s*([\w-]+)/.exec(line);
    const m = FIELD_RE.exec(tier ? `effort: ${tier[1]}` : line);
    if (m) fields[m[1]] = pyStrip(m[2]);
    // story: e91s03 — ADR-0009 keeps the phase in the metadata map.
    const phase = /\bbigpowers-phase:\s*([\w-]+)/.exec(line);
    if (phase) fields.phase = phase[1];
  }
  return fields;
}

function liveCatalog(skillsRoot) {
  const live = new Map();
  const dirs = fs.existsSync(skillsRoot) ? fs.readdirSync(skillsRoot) : [];
  for (const skillMd of dirs.map((d) => path.join(skillsRoot, d, 'SKILL.md')).filter(isFile).sort()) {
    // A retired-name stub is not part of the catalog.
    if (/^description: "TOMBSTONE/m.test(readText(skillMd))) continue;
    live.set(path.basename(path.dirname(skillMd)), { path: skillMd, ...parseLive(skillMd) });
  }
  return live;
}

/** The baseline value of a field: null and the text "null" both mean "not set". */
const baselineValue = (base, field) => {
  const v = base[field];
  return v === undefined || v === null || v === 'null' ? null : pyStr(v);
};

function driftWarnings(baseline, live) {
  const baseByName = new Map((baseline.skills || []).map((s) => [s.name, s]));
  const warnings = [];

  for (const [name, now] of live) {
    if (!baseByName.has(name)) {
      if (!hasException(now.path)) warnings.push(`WARNING: addition — new skill '${name}' not in frozen baseline`);
      continue;
    }
    const base = baseByName.get(name);
    for (const field of FIELDS) {
      const was = baselineValue(base, field);
      const is = now[field] === undefined ? null : now[field];
      if (was !== is && !hasException(now.path)) {
        warnings.push(`WARNING: structural change — '${name}' field '${field}' changed from ${pyRepr(was)} to ${pyRepr(is)}`);
      }
    }
  }
  for (const name of baseByName.keys()) {
    if (!live.has(name)) warnings.push(`WARNING: removal — skill '${name}' present in baseline but missing from live catalog`);
  }
  return warnings;
}

function main(argv) {
  const [baselinePath, skillsRoot] = argv;
  const baseline = yaml.load(fs.readFileSync(baselinePath, 'utf8'), { schema: yaml.CORE_SCHEMA }) || {};
  for (const w of driftWarnings(baseline, liveCatalog(skillsRoot))) process.stdout.write(`${w}\n`);
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { parseLive, liveCatalog, driftWarnings };
