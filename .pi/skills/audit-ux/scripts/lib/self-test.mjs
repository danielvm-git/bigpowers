// FORK-015: browser self-test for audit-ux. Starts the test app in both variants,
// walks the happy paths through the real driver (walk.mjs serve/do/stop), runs every
// machine pass, and requires: each pass flags its rules on "bad", nothing on "good".
// Needs Playwright (AUDIT_UX_PLAYWRIGHT). Takes minutes; check.mjs is the fast check.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, launchBrowser } from './browser.mjs';
import { checkPlan, withDefaults } from './plan.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL = join(HERE, '..', '..');
const APP = join(SKILL, 'fixtures', 'app');
const START_TIMEOUT_MS = 30000;

// The rules each pass MUST raise on the bad variant (fixtures/app comments name the cause).
const EXPECT_BAD = {
  fuzz: ['X-ERR-6', 'X-SAFE-2'], flow: ['X-ONCE-1', 'X-SAFE-3', 'X-ERR-14', 'X-NAV-6'], fault: ['X-ERR-2', 'X-SAFE-1', 'X-ERR-5', 'X-ERR-9'],
  volume: ['X-LIST-1', 'X-LIST-3', 'X-LIST-4', 'X-SPEED-2'], crawl: ['X-NAV-8', 'X-NAV-4'], role: ['X-ROLE-1'], kbd: ['X-KEY-1'], mobile: ['X-KEY-2'],
  odd: ['X-FORM-7', 'X-LIST-12'], state: ['X-ROLE-2'], collate: ['X-LIST-5'], sibling: ['X-WORD-2'], slow: ['X-SPEED-2'],
  words: ['X-WORD-1', 'X-WORD-4'], recipe: ['X-ERR-6'], log: ['X-SPEED-3'],
};

const H1 = { path: 'H1', actions: [{ op: 'mark', path: 'H1' }, { op: 'goto', url: '/clients' }, { op: 'click', target: { text: 'Új ügyfél', exact: true } },
  { op: 'fillForm', fields: [{ target: { label: 'Név' }, value: 'Teszt Elek' }, { target: { label: 'Adószám' }, value: '22336301-1-20' }, { target: { label: 'Összeg' }, value: '1500' }, { target: { label: 'E-mail' }, value: 'teszt@example.com' }] },
  { op: 'click', target: { text: 'Mentés', exact: true } }] };
const S1 = { path: 'S1', actions: [{ op: 'mark', path: 'S1' }, { op: 'goto', url: '/products/new' },
  { op: 'fillForm', fields: [{ target: { label: 'Név' }, value: 'Termék A' }, { target: { label: 'Összeg' }, value: '990' }] }, { op: 'click', target: { text: 'Mentés', exact: true } }] };

function start(args, ready) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => reject(new Error(`${args[0]} did not start in time: ${out.slice(-300)}`)), START_TIMEOUT_MS);
    const onData = (d) => { out += d; const m = ready.exec(out); if (m) { clearTimeout(timer); resolve({ child, match: m }); } };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => { clearTimeout(timer); if (!ready.test(out)) reject(new Error(`${args[0]} exited ${code}: ${out.slice(-300)}`)); });
  });
}

async function storageStates(pw, base, dir) {
  const browser = await launchBrowser(pw);
  for (const role of ['owner', 'reader']) {
    const ctx = await browser.newContext({ baseURL: base });
    await (await ctx.newPage()).goto(`/login?role=${role}`);
    await ctx.storageState({ path: join(dir, `${role}.json`) });
  }
  await browser.close();
}

async function drive(dir, route, body) {
  const info = JSON.parse(readFileSync(join(dir, 'rec', 'driver.json'), 'utf8'));
  const res = await fetch(`http://${info.host}:${info.port}${route}`, { method: 'POST', headers: { 'x-walk-token': info.token }, body: JSON.stringify(body ?? {}) });
  const reply = await res.json();
  if (route === '/do' && !reply.ok) throw new Error(`the driver failed on ${body.path}: ${reply.error}`);
  return reply;
}

function planFor(base, dir, quick) {
  const ctl = (cmd) => `${JSON.stringify(process.execPath)} ${JSON.stringify(join(APP, 'ctl.mjs'))} ${cmd} --base ${base} --entity clients`;
  return withDefaults(checkPlan({
    base, storage: join(dir, 'owner.json'), locale: 'hu', api: '/api/', minutes: 30, paths: ['H1'],
    routes: ['/clients', '/clients/new'], id_routes: ['/clients/{id}'], never: ['Kiállítás'], values_per_field: quick ? 3 : 12,
    faults: quick ? ['500', 'slow', '422'] : undefined,
    fields: { Adószám: { class: 'tax_number', fresh: 'hu_tax', reset: 'clients' }, ...(quick ? { Név: { limit: 6 } } : {}) },
    entities: { clients: { list: '/clients', seed: ctl('seed --count {n} --values {values} --status {status}'), reset: ctl('reset'), sort: { text: 'Név', exact: true }, states: ['active', 'archived'] } },
    roles: { reader: join(dir, 'reader.json') }, siblings: { H1: 'S1' },
    recipes: [{ id: 'R1', code: 'tax_number_taken', path: 'H1', set: { Adószám: '66891789-4-41' }, repeat: 2, reset: 'clients' }],
    glossary: [{ term: 'Ügyfél', avoid: ['Vevő'] }], log: `cat ${JSON.stringify(join(dir, 'app.log'))}`,
  }));
}

function verdict(variant, run, dir) {
  const problems = [];
  const by = {};
  for (const a of run.anomalies) (by[a.pass] ??= new Set()).add(a.rule);
  const errors = run.coverage.filter((c) => c.status === 'error');
  for (const e of errors) problems.push(`${variant}: pass ${e.pass} errored: ${e.reason}`);
  if (variant === 'good') {
    for (const a of run.anomalies) problems.push(`good: ${a.pass} ${a.rule} ${String(a.evidence).slice(0, 120)}`);
    if (run.reconciliation.some((x) => x.shown !== 'well')) problems.push(`good: recipe shown ${JSON.stringify(run.reconciliation)}`);
  } else {
    for (const [pass, rules] of Object.entries(EXPECT_BAD)) for (const rule of rules) if (!by[pass]?.has(rule)) problems.push(`bad: ${pass} did not raise ${rule}`);
  }
  if (!existsSync(join(dir, 'out', 'effort.json'))) problems.push(`${variant}: effort.json missing`);
  return problems;
}

async function oneVariant(pw, variant, quick, runReplay) {
  const dir = mkdtempSync(join(tmpdir(), `audit-ux-${variant}-`));
  const server = await start([join(APP, 'server.mjs'), '--variant', variant, '--port', '0', '--log', join(dir, 'app.log')], /READY (\d+)/);
  const base = `http://127.0.0.1:${server.match[1]}`;
  try {
    await storageStates(pw, base, dir);
    const walk = await start([join(SKILL, 'scripts', 'walk.mjs'), 'serve', '--base', base, '--out', join(dir, 'rec'), '--storage', join(dir, 'owner.json'), '--locale', 'hu'], /walk: serving/);
    await drive(dir, '/do', H1);
    await drive(dir, '/do', S1);
    await drive(dir, '/stop').catch(() => {});
    walk.child.kill();
    const plan = planFor(base, dir, quick);
    writeFileSync(join(dir, 'machine-plan.json'), JSON.stringify(plan, null, 1));
    const { run } = await runReplay({ recording: join(dir, 'rec', 'recording.jsonl'), plan, out: join(dir, 'out'), pw, traces: false });
    return { variant, dir, anomalies: run.anomalies.length, problems: verdict(variant, run, dir) };
  } finally {
    server.child.kill();
  }
}

export async function runSelfTest({ quick = true } = {}) {
  const pw = await loadPlaywright();
  const { runReplay } = await import('../replay.mjs');
  const t0 = Date.now();
  const results = await Promise.all(['bad', 'good'].map((v) => oneVariant(pw, v, quick, runReplay)));
  for (const r of results) {
    process.stdout.write(`${r.variant}: ${r.anomalies} anomalies, ${r.problems.length ? `${r.problems.length} PROBLEMS` : 'OK'} (${r.dir})\n`);
    for (const p of r.problems) process.stdout.write(`  - ${p}\n`);
  }
  const ok = results.every((r) => !r.problems.length);
  process.stdout.write(`self-test ${ok ? 'PASS' : 'FAIL'} in ${Math.round((Date.now() - t0) / 1000)} s${quick ? ' (quick)' : ''}\n`);
  return ok;
}
