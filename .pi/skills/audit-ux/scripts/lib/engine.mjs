// FORK-015: the shared run state for replay.mjs. A case is one fresh browser
// context: no state leaks between cases, and a trace is kept only when the case
// adds an anomaly (traces are the owner's evidence, not a log of everything).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { perform, withOverrides } from './actions.mjs';
import { settle, watchPage } from './oracles.mjs';
import { isNever } from './plan.mjs';
import { fieldsOf, pathsOf } from './recording.mjs';
import { freshValue } from './values.mjs';

const LOCALES = { hu: 'hu-HU', en: 'en-GB', de: 'de-DE' };
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 375, height: 812 };

export function createRun({ pw, browser, plan, steps, values, out, traces = true }) {
  for (const d of ['traces', 'shots']) mkdirSync(join(out, d), { recursive: true });
  return { pw, browser, plan, values, out, traces, paths: pathsOf(steps), anomalies: [], coverage: [], reconciliation: [],
    started: Date.now(), deadline: Date.now() + plan.minutes * 60000, caseNo: 0 };
}

export const outOfTime = (run) => Date.now() > run.deadline;

export function anomaly(run, pass, rule, data) {
  run.anomalies.push({ id: `A${run.anomalies.length + 1}`, pass, rule, ...data });
}

export function cover(run, pass, status, info = {}) {
  run.coverage.push({ pass, status, ...info });
}

// The paths a pass replays: the plan's list, or every happy path (H*).
export function happyPaths(run) {
  const wanted = run.plan.paths ?? [...run.paths.keys()].filter((p) => p.startsWith('H'));
  return wanted.filter((p) => run.paths.has(p)).map((p) => [p, run.paths.get(p)]);
}

function contextOptions(run, opts) {
  const o = { baseURL: run.plan.base, locale: LOCALES[run.plan.locale] ?? run.plan.locale, viewport: DESKTOP };
  const storage = opts.storage === undefined ? run.plan.storage : opts.storage;
  if (storage) o.storageState = storage;
  if (opts.mobile) Object.assign(o, { viewport: PHONE, isMobile: true, hasTouch: true });
  return o;
}

export async function openPage(run, opts = {}) {
  const context = await run.browser.newContext(contextOptions(run, opts));
  if (run.traces) await context.tracing.start({ screenshots: true, snapshots: true }).catch(() => {});
  const page = await context.newPage();
  return { context, page, ev: watchPage(page) };
}

async function closePage(run, handle, label, keep) {
  let trace = null;
  if (run.traces) {
    trace = keep ? join(run.out, 'traces', `${label}.zip`) : null;
    await handle.context.tracing.stop(trace ? { path: trace } : {}).catch(() => {});
  }
  await handle.context.close().catch(() => {});
  return trace;
}

// Fresh values for unique fields (plan.fields[key].fresh); explicit overrides win.
export function caseOverrides(run, steps, overrides = {}) {
  const out = {};
  for (const f of fieldsOf(steps)) {
    const kind = run.plan.fields?.[f.key]?.fresh;
    if (kind) out[f.key] = freshValue(kind, f.value, run.caseNo);
  }
  return { ...out, ...overrides };
}

// Replays steps [from, until) on a case handle. Scripts NEVER press a never-trigger control.
export async function replay(run, h, steps, { overrides, until = steps.length, from = 0, onBefore, noSettle = false } = {}) {
  for (let i = from; i < until; i += 1) {
    const step = steps[i];
    if (isNever(run.plan, step)) return { ok: false, blocked: true, at: i, error: `step ${i} presses never-trigger control '${step.target?.name ?? step.target?.text}'` };
    if (onBefore) await onBefore(i, step);
    try {
      await perform(h.page, withOverrides(step, overrides), run.plan.base);
      if (!(noSettle && i === until - 1)) await settle(h.page, h.ev, { min: 50, quiet: 150 });
    } catch (err) {
      return { ok: false, at: i, error: String(err.message).split('\n')[0] };
    }
  }
  return { ok: true, at: until };
}

const caseLabel = (run, pass, label) => `${pass}-${String(run.caseNo).padStart(4, '0')}-${label}`.replace(/[^\w.-]+/g, '_').slice(0, 90);

// One case: a fresh context, fn(handle), and a trace saved only when an anomaly was added.
export async function runCase(run, pass, label, opts, fn) {
  run.caseNo += 1;
  const before = run.anomalies.length;
  const handle = await openPage(run, opts);
  const name = caseLabel(run, pass, label);
  let result = null;
  try { result = await fn(handle, name); } catch (err) {
    anomaly(run, pass, 'SCRIPT', { case: label, evidence: `the case stopped: ${String(err.message).split('\n')[0]}` });
  }
  const added = run.anomalies.length > before;
  const trace = await closePage(run, handle, name, added);
  if (trace) run.anomalies.slice(before).forEach((a) => { a.trace = trace; });
  return result;
}

export async function shot(run, page, name) {
  const file = join(run.out, 'shots', `${name.replace(/[^\w.-]+/g, '_')}.png`);
  await page.screenshot({ path: file, fullPage: true }).catch(() => {});
  return file;
}

export function writeResults(run) {
  const summary = { anomalies: run.anomalies.length, byRule: {}, passes: {} };
  for (const a of run.anomalies) summary.byRule[a.rule] = (summary.byRule[a.rule] ?? 0) + 1;
  for (const c of run.coverage) summary.passes[c.pass] = c.status;
  writeFileSync(join(run.out, 'anomalies.json'), `${JSON.stringify(run.anomalies, null, 1)}\n`);
  writeFileSync(join(run.out, 'coverage.json'), `${JSON.stringify({ coverage: run.coverage, reconciliation: run.reconciliation, minutes: (Date.now() - run.started) / 60000 }, null, 1)}\n`);
  return summary;
}
