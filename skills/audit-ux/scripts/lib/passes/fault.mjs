// FORK-015: fault pass. Answers each recorded API call with each fault and runs the
// seven error checks (WALK-METHOD.md § Error checks). Browser-level only: it tests how
// the screen handles an error answer, never whether the backend sends the right one.
import { anomaly, caseOverrides, cover, happyPaths, outOfTime, replay, runCase } from '../engine.mjs';
import { busyVisible, errorChecks, pageState } from '../oracles.mjs';
import { apiCallsOf } from '../recording.mjs';
import { enabled, submitContext } from './common.mjs';

const PASS = 'fault';
export const FAULTS = ['500', '503', 'timeout', 'offline', 'slow', '401', '403', '404', '409', '422', '429', 'garbled'];
const TIMEOUT_HOLD_MS = 15000;
const SLOW_MS = 3000;

const bodyFor = (status) => JSON.stringify({ code: `injected_${status}`, message: 'Injected fault',
  ...(status === 409 || status === 422 ? { errors: [{ field: '_injected', code: 'injected', message: 'Injected error' }] } : {}) });

function handlerFor(fault, call) {
  return async (route) => {
    if (route.request().method() !== call.method) return route.fallback();
    if (fault === 'offline') return route.abort('internetdisconnected');
    if (fault === 'timeout') { await new Promise((ok) => { setTimeout(ok, TIMEOUT_HOLD_MS); }); return route.abort('timedout').catch(() => {}); }
    if (fault === 'slow') { await new Promise((ok) => { setTimeout(ok, SLOW_MS); }); return route.continue().catch(() => {}); }
    if (fault === 'garbled') return route.fulfill({ status: 200, contentType: 'application/json', body: '<<garbled' });
    return route.fulfill({ status: Number(fault), contentType: 'application/json', body: bodyFor(Number(fault)) });
  };
}

const matcher = (r, call) => {
  const re = new RegExp(`^${call.pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]+')}$`);
  return (url) => re.test(url.pathname);
};

// X-FB-1: a slow answer MUST show feedback within 1 s (busy, disabled, or a status line).
async function slowFeedback(h, submit, before) {
  const end = Date.now() + 1000;
  while (Date.now() < end) {
    const s = await pageState(h.page);
    if ((await busyVisible(h.page)) || !(await enabled(h.page, submit)) || s.live.length > before.live.length) return [];
    await h.page.waitForTimeout(100);
  }
  return [{ rule: 'X-FB-1', evidence: 'a 3 s answer showed no busy state, no disabled control and no status within 1 s' }];
}

// One call, one fault: returns the failing rules (the sibling pass reuses this).
export async function faultCase(r, label, steps, call, fault) {
  const ctx = submitContext(r, steps);
  const step = steps[call.step];
  const fields = (ctx?.fields ?? []).filter((f) => f.step < call.step);
  return runCase(r, PASS, `${label}-${call.method}-${fault}`, {}, async (h) => {
    const ov = caseOverrides(r, steps);
    await h.page.route(matcher(r, call), handlerFor(fault, call));
    if (!(await replay(r, h, steps, { overrides: ov, until: call.step })).ok) return null;
    const before = await pageState(h.page);
    await replay(r, h, steps, { overrides: ov, from: call.step, until: call.step + 1, noSettle: true });
    const submit = step.op === 'click' ? step.target : null;
    if (fault === 'slow') return slowFeedback(h, submit, before);
    const typed = fields.map((f) => ({ ...f, value: ov[f.key] ?? f.value }));
    const { failures } = await errorChecks(h.page, { before, fields: typed, submit, successUrl: ctx?.successUrl, allow: typed.map((f) => f.value) });
    return failures;
  });
}

export async function run(r) {
  const faults = r.plan.faults ?? FAULTS;
  for (const [label, steps] of happyPaths(r)) {
    const calls = apiCallsOf(steps, r.plan.api);
    if (!calls.length) { cover(r, PASS, 'skipped', { path: label, reason: `no recorded call starts with ${r.plan.api}` }); continue; }
    for (const call of calls) {
      for (const fault of faults) {
        if (outOfTime(r)) { cover(r, PASS, 'cut', { path: label, at: `${call.method} ${call.pattern} ${fault}` }); return; }
        const out = await faultCase(r, label, steps, call, fault);
        if (out === null) { cover(r, PASS, 'note', { path: label, call: call.pattern, fault, note: 'replay stopped before the call' }); continue; }
        for (const f of out) anomaly(r, PASS, f.rule, { path: label, call: `${call.method} ${call.pattern}`, fault, evidence: f.evidence });
      }
    }
    cover(r, PASS, 'ran', { path: label, calls: calls.length, faults: faults.length });
  }
}
