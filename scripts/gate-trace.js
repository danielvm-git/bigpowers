#!/usr/bin/env node
// story: e56s07
// story: e80s01
// gate-trace — the traceability decision table as a program. Reads specs/traceability-matrix.json
// and specs/blind-spots.json and prints PASS, CONCERNS, FAIL or WAIVED. Exit 1 on FAIL only.
// Usage: node scripts/gate-trace.js [--root <dir>] [--self-test]
'use strict';

const fs = require('fs');
const path = require('path');

const NOT_STARTED = new Set(['backlog', 'todo', 'planned', 'deferred']);
const LEVELS = ['PASS', 'CONCERNS', 'FAIL'];

/** The top quarter of distinct WSJF scores counts as P0, as in trace-stories --strict. */
function p0Cutoff(stories) {
  const sorted = [...new Set(stories.map((s) => Number(s.wsjf)))].sort((a, b) => b - a);
  return sorted[Math.max(0, Math.floor(sorted.length / 4) - 1)] ?? 0;
}

function ratios(stories) {
  const started = stories.filter((s) => !NOT_STARTED.has(s.status));
  const links = stories.flatMap((s) => s.links || []);
  return {
    started,
    coverage: started.length ? started.filter((s) => s.links.length).length / started.length : 1,
    heuristic: links.length ? links.filter((l) => l.confidence !== 'high').length / links.length : 0,
  };
}

/** Rules in order, first match wins: R1, R3 fail; R2, R4, R6 concern; R5 passes. */
function baseVerdict(stories, findings, { coverage, started }) {
  const cutoff = p0Cutoff(stories);
  const ids = (list) => list.map((s) => s.id).join(', ');
  const untagged = started.filter((s) => s.status !== 'done' && !s.links.some((l) => l.confidence === 'high'));
  if (untagged.length) return ['FAIL', `R1: started stories with no code tag: ${ids(untagged)}`];
  const dark = started.filter((s) => Number(s.wsjf) >= cutoff && !s.links.length);
  if (dark.length) return ['FAIL', `R3: P0 stories with 0% coverage: ${ids(dark)}`];
  const has = (check) => findings.filter((f) => f.check === check);
  if (has('verify-gap').length) return ['CONCERNS', `R2: done stories without verify evidence: ${has('verify-gap').length}`];
  if (coverage < 0.6) return ['CONCERNS', `R4: coverage ${Math.round(coverage * 100)}% is below 60%`];
  if (has('sc-gap').length) return ['CONCERNS', `R6: P0 stories without SC-…-P0 scenarios in tests: ${has('sc-gap').length}`];
  if (coverage >= 0.8 && !findings.some((f) => f.severity === 'HIGH')) return ['PASS', 'R5: coverage and evidence meet the bar'];
  return ['CONCERNS', `coverage ${Math.round(coverage * 100)}% or HIGH findings keep it below the PASS bar`];
}

function evaluate(matrix, blind, { drift = false } = {}) {
  const stories = matrix.stories || [];
  if (!stories.length) return { verdict: 'WAIVED', rationale: 'the matrix has no stories', heuristic_ratio: 0, downgrade_applied: false };
  const stats = ratios(stories);
  let [verdict, rationale] = baseVerdict(stories, blind.findings || [], stats);
  const before = verdict;
  // Links guessed from file names or task text are weak evidence: downgrade.
  const steps = stats.heuristic > 0.8 ? 2 : stats.heuristic > 0.5 ? 1 : 0;
  verdict = LEVELS[Math.min(LEVELS.indexOf(verdict) + steps, 2)];
  if (drift && verdict === 'PASS') [verdict, rationale] = ['CONCERNS', 'drift: run scripts/check-spec-drift.sh'];
  return { verdict, rationale, heuristic_ratio: Number(stats.heuristic.toFixed(2)), downgrade_applied: before !== LEVELS[LEVELS.indexOf(verdict)] && steps > 0 };
}

function selfTest() {
  const link = (confidence = 'high') => ({ confidence });
  const story = (over = {}) => ({ id: 'e01s01', wsjf: 5, status: 'done', links: [link()], ...over });
  const run = (stories, findings = [], opts) => evaluate({ stories }, { findings }, opts).verdict;
  const cases = [
    ['clean matrix passes', run([story()]), 'PASS'],
    ['R1 started story without a tag', run([story({ status: 'in_progress', links: [] })]), 'FAIL'],
    ['a backlog story needs no code', run([story(), story({ id: 'e01s02', status: 'backlog', links: [] })]), 'PASS'],
    ['R3 done P0 story with no coverage', run([story({ links: [] })]), 'FAIL'],
    ['R2 verify gap', run([story()], [{ check: 'verify-gap', severity: 'HIGH' }]), 'CONCERNS'],
    ['R4 low coverage', run([story(), story({ wsjf: 9 }), ...[1, 2, 3].map(() => story({ wsjf: 1, links: [] }))].map((s, i) => ({ ...s, id: `s${i}`, wsjf: i < 2 ? 9 : 1 }))), 'CONCERNS'],
    ['R6 scenario gap', run([story()], [{ check: 'sc-gap', severity: 'MEDIUM' }]), 'CONCERNS'],
    ['one-level downgrade', run([story({ links: [link(), link('low'), link('medium')] })]), 'CONCERNS'],
    ['two-level downgrade', run([story({ links: [link('low')] })]), 'FAIL'],
    ['drift caps a PASS', run([story()], [], { drift: true }), 'CONCERNS'],
    ['no stories is WAIVED', run([]), 'WAIVED'],
  ];
  const bad = cases.filter(([, got, want]) => got !== want);
  for (const [name, got, want] of cases) console.log(`${got === want ? 'PASS' : 'FAIL'} ${name}: ${got}`);
  process.exit(bad.length ? 1 : 0);
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest();
  const root = argv.includes('--root') ? argv[argv.indexOf('--root') + 1] : path.resolve(__dirname, '..');
  const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(root, 'specs', f), 'utf8')); } catch { return null; } };
  const matrix = read('traceability-matrix.json');
  const blind = read('blind-spots.json');
  const drift = (read('drift-report.json')?.suspect_links || []).length > 0;
  const result = matrix && blind
    ? evaluate(matrix, blind, { drift })
    : { verdict: 'WAIVED', rationale: 'matrix or blind-spot data is missing', heuristic_ratio: 0, downgrade_applied: false };
  console.log(['gate_trace:', ...Object.entries({ verdict: result.verdict, generated_at: new Date().toISOString(), ...result })
    .filter(([k], i, all) => all.findIndex(([n]) => n === k) === i).map(([k, v]) => `  ${k}: ${JSON.stringify(v)}`)].join('\n'));
  process.exitCode = result.verdict === 'FAIL' ? 1 : 0;
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { evaluate, p0Cutoff };
