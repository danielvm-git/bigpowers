#!/usr/bin/env node
// story: e45s01
// story: BUG-2026-12-09-run-benchmark-nameerror
'use strict';
/*
 * Run skill benchmarks from specs/benchmarks/ with a train/validation split and delta grading.
 * Port of run-benchmark.py, which crashed with a NameError on every real run (see the bug record).
 *
 *   run-benchmark.js <skill> [--baseline]     benchmark one skill
 *   run-benchmark.js --all [--baseline]       benchmark every skill with a definition
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { yaml } = require('./bp-yaml');
const { PyFloat, loadYaml, pyRound, pyStrip, pyDumpsCompact, writeTextAtomic } = require('./py-compat');

const REPO_ROOT = path.dirname(path.dirname(__dirname));
const BENCH_DIR = path.join(REPO_ROOT, 'specs', 'benchmarks');
const REPORTS_DIR = path.join(BENCH_DIR, 'reports');
const DEFAULT_RUNS = 3;
const GRADER_TIMEOUT_MS = 15000;

const num = (v) => Number(v instanceof PyFloat ? v.value : v);
const flt = (x) => new PyFloat(x);
const orFloat = (v, dflt) => (v === undefined ? flt(dflt) : v);

function loadDefinition(skill) {
  const file = path.join(BENCH_DIR, `${skill}.yaml`);
  if (!fs.existsSync(file)) {
    process.stderr.write(`ERROR: no benchmark definition at ${file}\n`);
    process.exit(1);
  }
  return loadYaml(file);
}

const listSkills = () => fs.readdirSync(BENCH_DIR)
  .filter((f) => f.endsWith('.yaml') && f !== 'axes.yaml')
  .map((f) => path.basename(f, '.yaml'))
  .sort();

/** True when the grader command passes: PASS in its output without FAIL, or else exit code 0. */
function runCodeGrader(command, cwd) {
  const r = spawnSync('bash', ['-c', command], { cwd, encoding: 'utf8', timeout: GRADER_TIMEOUT_MS });
  if (r.error) return false; // timeout or bash missing
  const out = pyStrip(`${r.stdout}${r.stderr}`).toUpperCase();
  if (out.includes('PASS') && !out.includes('FAIL')) return true;
  return r.status === 0;
}

/** [rate, status]: a rate of -1 means "not measured here". */
function scenarioPassRate(scenario, runs, withSkill) {
  const grader = scenario.grader || {};
  const gtype = grader.type === undefined ? 'code' : grader.type;
  if (gtype === 'rubric') return [-1, 'pending_agent_eval'];
  if (gtype !== 'code') return [-1, 'unsupported_grader'];
  const command = grader.command || '';
  if (!command) return [-1, 'missing_command'];
  // No agent runs here, so there is no honest without-skill number (e58s01).
  if (!withSkill) return [-1, 'unmeasured'];
  let passes = 0;
  for (let i = 0; i < runs; i += 1) if (runCodeGrader(command, REPO_ROOT)) passes += 1;
  return [passes / runs, 'code'];
}

function passAtK(scenarios, runs, withSkill) {
  let totalWeight = 0;
  let weighted = 0;
  for (const sc of scenarios) {
    const [rate, status] = scenarioPassRate(sc, runs, withSkill);
    if (status === 'pending_agent_eval' || status === 'unmeasured') continue;
    const weight = num(sc.weight === undefined ? 1 : sc.weight);
    totalWeight += weight;
    weighted += weight * Math.max(rate, 0);
  }
  return totalWeight === 0 ? null : flt(pyRound(weighted / totalWeight, 2));
}

const deltaOf = (a, b) => (a === null || b === null ? null : flt(pyRound(num(a) - num(b), 2)));

function deltaSummary(valDelta) {
  if (valDelta === null) return 'UNMEASURED: no without-skill agent run, so there is no real delta';
  if (num(valDelta) < 0) return `REGRESSION: validation Δ ${valDelta} — do NOT ship`;
  if (num(valDelta) < 0.05) return `WARN: validation Δ ${valDelta} — marginal contribution`;
  return `OK: validation Δ ${valDelta}`;
}

function partitionScenarios(scenarios) {
  const train = [];
  const validation = [];
  for (const sc of scenarios) (sc.split === 'train' ? train : validation).push(sc);
  return [train, validation];
}

function buildSplitReport(scenarios, runs) {
  if (!scenarios.length) return { with_skill: null, without_skill: null, delta: null, scenarios: [] };
  const withScore = passAtK(scenarios, runs, true);
  const withoutScore = passAtK(scenarios, runs, false);
  return { with_skill: withScore, without_skill: withoutScore, delta: deltaOf(withScore, withoutScore), scenarios: scenarios.map((sc) => sc.id) };
}

function scenarioDetails(scenarios, runs) {
  return scenarios.map((sc) => {
    const split = sc.split === undefined ? 'validation' : sc.split;
    const weight = orFloat(sc.weight, 1);
    const [withRate, status] = scenarioPassRate(sc, runs, true);
    const [withoutRate] = scenarioPassRate(sc, runs, false);
    if (status === 'pending_agent_eval') return { id: sc.id, split, status, weight };
    const withValue = flt(pyRound(Math.max(withRate, 0), 2));
    const withoutValue = withoutRate < 0 ? null : flt(pyRound(withoutRate, 2));
    return { id: sc.id, split, with_pass_rate: withValue, without_pass_rate: withoutValue, delta: deltaOf(withValue, withoutValue), weight };
  });
}

/** PyYAML's yaml.dump(data, default_flow_style=False): sorted keys, block style, sequences not indented. */
function dumpYaml(value, indent = '') {
  const scalar = (v) => {
    if (v === null || v === undefined) return 'null';
    if (v instanceof PyFloat) return v.toString();
    if (typeof v === 'string') return yaml.dump(v, { lineWidth: -1 }).trimEnd();
    return String(v);
  };
  const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof PyFloat);
  const lines = [];
  const emitMap = (obj, pad, firstPrefix) => {
    const keys = Object.keys(obj).sort();
    keys.forEach((key, i) => {
      const lead = i === 0 && firstPrefix !== undefined ? firstPrefix : pad;
      const v = obj[key];
      if (Array.isArray(v) && v.length === 0) lines.push(`${lead}${key}: []`);
      else if (isMap(v) && Object.keys(v).length === 0) lines.push(`${lead}${key}: {}`);
      else if (Array.isArray(v)) {
        lines.push(`${lead}${key}:`);
        for (const item of v) {
          if (isMap(item)) emitMap(item, `${pad}  `, `${pad}- `);
          else lines.push(`${pad}- ${scalar(item)}`);
        }
      } else if (isMap(v)) {
        lines.push(`${lead}${key}:`);
        emitMap(v, `${pad}  `);
      } else lines.push(`${lead}${key}: ${scalar(v)}`);
    });
  };
  emitMap(value, indent);
  return `${lines.join('\n')}\n`;
}

const isoToday = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

function runBenchmark(skill, baseline = false) {
  const definition = loadDefinition(skill);
  const runs = Math.trunc(num(definition.runs === undefined ? DEFAULT_RUNS : definition.runs));
  const scenarios = definition.scenarios || [];
  const [trainSc, valSc] = partitionScenarios(scenarios);
  const today = isoToday();
  const report = {
    skill,
    run_date: today,
    runs_per_scenario: runs,
    train: buildSplitReport(trainSc, runs),
    validation: buildSplitReport(valSc, runs),
    scenarios: scenarioDetails(scenarios, runs),
  };
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const yamlPath = path.join(REPORTS_DIR, `BENCHMARK-${skill}-${today}.yaml`);
  const jsonPath = path.join(REPORTS_DIR, `benchmark-${skill}.json`);
  const split = (r) => ({ pass_at_k_with: r.with_skill, pass_at_k_without: r.without_skill, delta: r.delta });
  writeTextAtomic(yamlPath, dumpYaml({
    skill, run_date: today, runs_per_scenario: runs, train: split(report.train), validation: split(report.validation), scenarios: report.scenarios,
  }));
  writeTextAtomic(jsonPath, pyDumpsCompact(report));
  process.stdout.write(`Wrote ${yamlPath}\nWrote ${jsonPath}\n`);
  if (baseline) {
    fs.copyFileSync(yamlPath, path.join(REPORTS_DIR, `BASELINE-${skill}.yaml`));
    fs.copyFileSync(jsonPath, path.join(REPORTS_DIR, `baseline-${skill}.json`));
    process.stdout.write(`Pinned baseline for ${skill}\n`);
  }
  process.stdout.write(`${deltaSummary(report.validation.delta)}\n`);
  return report;
}

const USAGE = `usage: run-benchmark.js [-h] [--all] [--baseline] [skill]

Run skill quality benchmarks

positional arguments:
  skill       Skill name to benchmark

options:
  -h, --help  show this help message and exit
  --all       Benchmark all skills with definitions
  --baseline  Pin results as baseline
`;

function main(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith('--')));
  const skill = argv.find((a) => !a.startsWith('-'));
  if (argv.includes('-h') || flags.has('--help')) {
    process.stdout.write(USAGE);
    return;
  }
  const baseline = flags.has('--baseline');
  if (flags.has('--all')) {
    for (const s of listSkills()) runBenchmark(s, baseline);
  } else if (skill) {
    runBenchmark(skill, baseline);
  } else {
    process.stdout.write(USAGE);
    process.exit(1);
  }
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { scenarioPassRate, passAtK, deltaOf, deltaSummary, partitionScenarios, dumpYaml, runBenchmark };
