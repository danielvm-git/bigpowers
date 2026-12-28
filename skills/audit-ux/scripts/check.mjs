#!/usr/bin/env node
// FORK-015: fast audit-ux self-check, no browser (the skill's `→ verify:`). It proves
// the parts that need no app: test values, the machine-plan contract, the recording
// format, the pass registry, and that every rule a script raises exists in UX-RULES.md.
// The browser self-test (replay.mjs --self-test) proves the passes against the test app.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkStep } from './lib/actions.mjs';
import { checkPlan, PASSES, PlanError, withDefaults } from './lib/plan.mjs';
import { apiCallsOf, fieldsOf, mutationIndex, pathsOf, readRecording } from './lib/recording.mjs';
import { casesFor, checkValues, expand, loadValues } from './lib/values.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL = join(HERE, '..');
const results = [];
const check = (name, fn) => { try { const ok = fn(); results.push([name, ok === false ? 'FAIL' : 'ok', '']); } catch (err) { results.push([name, 'FAIL', String(err.message).split('\n')[0]]); } };
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const read = (p) => readFileSync(join(SKILL, p), 'utf8');

const W = [9, 7, 3, 1, 9, 7, 3];
const taxOk = (v) => { if (!/^\d{8}-[1-5]-\d{2}$/.test(v) || v.startsWith('00000000')) return false; const s = W.reduce((a, w, i) => a + Number(v[i]) * w, 0); return Number(v[7]) === (10 - (s % 10)) % 10; };
const ibanOk = (i) => { let rem = 0; for (const c of i.slice(4) + i.slice(0, 4)) rem = /\d/.test(c) ? (rem * 10 + Number(c)) % 97 : (rem * 100 + c.charCodeAt(0) - 55) % 97; return rem === 1; };

const values = loadValues(join(SKILL, 'fixtures', 'test-values.json'));

check('test values: every entry expands, has an expect and a why', () => { const p = checkValues(values); assert(!p.length, p.slice(0, 3).join('; ')); });
check('test values: tax numbers match their expect', () => {
  for (const e of values.locales.hu.tax_number.filter((x) => /^\d{8}-\d-\d{2}$/.test(x.v))) assert(taxOk(e.v) === (e.expect === 'accept'), `${e.v} expect ${e.expect}`);
});
check('test values: IBANs match their expect', () => {
  for (const e of values.domain.iban.filter((x) => x.v && /^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(x.v))) assert(ibanOk(e.v) === (e.expect === 'accept'), `${e.v} expect ${e.expect}`);
});
check('test values: the collation sample sorts as recorded', () => {
  const c = values.locales.hu.collation;
  assert(JSON.stringify([...c.input].sort(new Intl.Collator('hu-HU').compare)) === JSON.stringify(c.expected_order), 'ICU hu order differs from expected_order');
});
check('test values: a repeat generator expands to its length', () => assert(expand({ gen: 'repeat', char: 'a', n: 256 }).length === 256, 'repeat 256'));
check('test values: field classes pick locale values first', () => {
  const cases = casesFor(values, { key: 'Összeg', meta: { tag: 'input', inputmode: 'decimal' } }, { locale: 'hu', fields: {} });
  assert(cases[0].value === '1,5' && cases[0].cls === 'number', `got ${JSON.stringify(cases[0])}`);
});

check('plan: a minimal plan passes and gets defaults', () => { const p = withDefaults(checkPlan({ base: 'http://localhost:3000' })); assert(p.api === '/api/' && p.minutes === 15 && p.passes.length === PASSES.length, 'defaults'); });
for (const [bad, why] of [[{ base: 'localhost' }, 'base without scheme'], [{ base: 'http://x', passes: ['nope'] }, 'unknown pass'], [{ base: 'http://x', minutes: 0 }, 'zero minutes'],
  [{ base: 'http://x', roles: { reader: '/no/such/file.json' } }, 'missing storage file'], [{ base: 'http://x', entities: { c: 'x' } }, 'entity not an object']]) {
  check(`plan: rejects ${why} with a remediation`, () => {
    try { checkPlan(bad); } catch (err) { assert(err instanceof PlanError && /remediation:/.test(err.message), 'no remediation'); return true; }
    throw new Error('accepted');
  });
}

check('recording: the sample parses into H1 and S1', () => { const p = pathsOf(readRecording(join(SKILL, 'fixtures', 'recording.sample.jsonl'))); assert(p.has('H1') && p.has('S1'), [...p.keys()].join(',')); });
check('recording: the sample H1 submits at step 3 with 4 fields', () => {
  const h1 = pathsOf(readRecording(join(SKILL, 'fixtures', 'recording.sample.jsonl'))).get('H1');
  assert(mutationIndex(h1, '/api/') === 3 && fieldsOf(h1).length === 4 && apiCallsOf(h1, '/api/').length === 1, 'shape');
});
check('actions: an unknown op is refused with a remediation', () => { try { checkStep({ op: 'teleport' }, 't'); } catch (err) { return /remediation:/.test(err.message); } throw new Error('accepted'); });

check('passes: every registered pass has a module', () => { const missing = PASSES.filter((p) => !existsSync(join(HERE, 'lib', 'passes', `${p}.mjs`))); assert(!missing.length, missing.join(',')); });
check('rules: every rule a script raises exists in UX-RULES.md', () => {
  const defined = new Set([...read('references/UX-RULES.md').matchAll(/^\| (X-[A-Z]+-\d+) \|/gm)].map((m) => m[1]));
  const files = readdirSync(join(HERE, 'lib', 'passes')).map((f) => join('scripts', 'lib', 'passes', f)).concat(['scripts/lib/oracles.mjs', 'fixtures/test-values.json']);
  const used = new Set(files.flatMap((f) => [...read(f).matchAll(/'(X-[A-Z]+-\d+)'|"rule": "(X-[A-Z]+-\d+)"/g)].map((m) => m[1] ?? m[2])));
  const missing = [...used].filter((r) => !defined.has(r));
  assert(!missing.length, `undefined: ${missing.join(', ')}`);
});
check('rules: every pattern and rule cited in the references exists', () => {
  const rules = new Set([...read('references/UX-RULES.md').matchAll(/^\| (X-[A-Z]+-\d+) \|/gm)].map((m) => m[1]));
  const pats = new Set([...read('references/UX-PATTERNS.md').matchAll(/^\| (XP-[A-Z]+-\d+) \|/gm)].map((m) => m[1]));
  const text = ['references/WALK-METHOD.md', 'references/UX-PATTERNS.md', 'REFERENCE.md', 'SKILL.md'].filter((f) => existsSync(join(SKILL, f))).map(read).join('\n');
  const bad = [...text.matchAll(/\b(XP?-[A-Z]+-\d+)\b/g)].map((m) => m[1]).filter((id) => !(id.startsWith('XP-') ? pats : rules).has(id));
  assert(!bad.length, `undefined: ${[...new Set(bad)].join(', ')}`);
});

for (const [name, status, why] of results) process.stdout.write(`${status === 'ok' ? 'ok  ' : 'FAIL'} ${name}${why ? ` — ${why}` : ''}\n`);
const failed = results.filter((r) => r[1] !== 'ok').length;
process.stdout.write(`check: ${results.length - failed}/${results.length} passed\n`);
process.exitCode = failed ? 1 : 0;
