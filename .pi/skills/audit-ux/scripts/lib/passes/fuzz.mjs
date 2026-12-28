// FORK-015: fuzz pass. Replays each happy path once per test value, one field at a
// time; every other field keeps its recorded (or fresh) value. Rules: X-ERR, X-SAFE,
// X-FORM in UX-RULES.md. Values: fixtures/test-values.json via values.mjs.
import { anomaly, caseOverrides, cover, happyPaths, outOfTime, replay, runCase } from '../engine.mjs';
import { pageState, rawTextHits, settle, since } from '../oracles.mjs';
import { runCommand } from '../plan.mjs';
import { casesFor, classFor } from '../values.mjs';
import { enabled, isMutation, short, shownIn, submitContext } from './common.mjs';

const PASS = 'fuzz';

// One submit with overrides: what was typed (the DOM value), what came back, what the page shows.
async function attempt(r, steps, ctx, h, overrides) {
  const pre = await replay(r, h, steps, { overrides, until: ctx.m });
  if (!pre.ok) return { blocked: pre.error };
  const typed = (await pageState(h.page, ctx.fields)).values;
  const before = await pageState(h.page);
  const t0 = Date.now();
  const sub = await replay(r, h, steps, { overrides, from: ctx.m, until: ctx.m + 1 });
  if (!sub.ok) return { blocked: sub.error };
  await settle(h.page, h.ev, { min: 300 });
  const muts = since(h.ev.responses, t0).filter(isMutation(r));
  return { typed, before, after: await pageState(h.page, ctx.fields), muts, success: muts.some((m) => m.status >= 200 && m.status < 300),
    serverError: muts.find((m) => m.status >= 500), errors: h.ev.errors.slice(), alerts: h.ev.dialogs.filter((d) => d.type === 'alert') };
}

function judgeRejected(r, ctx, field, c, a, flag) {
  const lost = ctx.fields.filter((f) => a.after.values[f.key] !== null && String(a.after.values[f.key]) !== String(a.typed[f.key])).map((f) => f.key);
  if (lost.length) flag(lost.some((k) => k !== field.key) ? 'X-SAFE-2' : 'X-SAFE-1', `after the rejection these fields lost their values: ${lost.join(', ')}`);
  const changed = a.after.text !== a.before.text || a.after.live.length || a.after.invalid.length;
  if (!changed) flag('X-ERR-1', 'the value was refused with no visible change');
  else if (!a.after.invalid.length) flag('X-ERR-6', 'the value was refused but no field is marked (aria-invalid)');
  if (changed && !['alert', 'invalid'].includes(a.after.focus)) flag('X-ERR-8', `focus stayed on ${a.after.focus || 'nothing'}, not the error summary or the field`);
  const raw = rawTextHits(a.after.text, Object.values(a.typed));
  if (raw.length) flag('X-ERR-5', `raw text after the rejection: ${raw.join(' | ')}`);
}

function judge(r, ctx, field, c, a, shown, flag, enabledAfter) {
  if (a.alerts.length) flag('X-FORM-7', `the value ran as script: alert "${a.alerts[0].message}" (hand to security-review)`);
  if (a.serverError || a.errors.length) flag('X-ERR-16', a.serverError ? `server answered ${a.serverError.status} to ${a.serverError.method} ${a.serverError.path}` : `page error: ${a.errors[0]}`);
  if (a.success && c.expect === 'reject') flag('X-ERR-6', 'a value that MUST be refused was saved');
  if (!a.success && c.expect === 'accept') flag('X-ERR-15', 'a valid or harmless value was refused');
  if (!a.success && !a.serverError) { judgeRejected(r, ctx, field, c, a, flag); if (!enabledAfter) flag('X-ERR-4', 'the submit control stays disabled after the rejection'); }
  if (a.success && shown && !shownIn(a.after.text, a.typed[field.key], c.cls, r.plan.locale)) flag('X-FORM-7', `saved ${short(a.typed[field.key])} but the next page does not show it unchanged`);
  if (a.success) { const raw = rawTextHits(a.after.text, Object.values(a.typed)); if (raw.length) flag('X-ERR-5', `raw text after saving: ${raw.join(' | ')}`); }
}

function resetFor(r, field) {
  const entity = r.plan.fields?.[field.key]?.reset;
  if (entity && r.plan.entities[entity]?.reset) runCommand(r.plan.entities[entity].reset, { entity, n: '', values: '', status: '' });
}

// The happy value shows on the success page? Only then can a changed read-back be judged.
async function baseline(r, label, steps, ctx, field) {
  resetFor(r, field);
  return runCase(r, PASS, `${label}-${field.key}-baseline`, {}, async (h) => {
    const a = await attempt(r, steps, ctx, h, caseOverrides(r, steps));
    return a.blocked || !a.success ? null : { shown: shownIn(a.after.text, a.typed[field.key], classFor(field, r.plan), r.plan.locale) };
  });
}

async function fuzzField(r, label, steps, ctx, field) {
  const base = await baseline(r, label, steps, ctx, field);
  if (!base) { cover(r, PASS, 'note', { path: label, field: field.key, note: 'the happy value did not save on replay; field skipped' }); return 0; }
  let n = 0;
  for (const c of casesFor(r.values, field, r.plan)) {
    if (outOfTime(r)) return -1;
    resetFor(r, field);
    await runCase(r, PASS, `${label}-${field.key}`, {}, async (h) => {
      const a = await attempt(r, steps, ctx, h, caseOverrides(r, steps, { [field.key]: c.value }));
      if (a.blocked) { cover(r, PASS, 'note', { path: label, field: field.key, value: short(c.value), note: `replay stopped: ${a.blocked}` }); return; }
      const flag = (rule, evidence) => anomaly(r, PASS, rule, { path: label, field: field.key, value: short(c.value), expect: c.expect, why: c.why, evidence });
      judge(r, ctx, field, c, a, base.shown, flag, await enabled(h.page, ctx.submit));
    });
    n += 1;
  }
  return n;
}

export async function run(r) {
  for (const [label, steps] of happyPaths(r)) {
    const ctx = submitContext(r, steps);
    if (!ctx) { cover(r, PASS, 'skipped', { path: label, reason: 'the path sends no state-changing request to the API' }); continue; }
    let cases = 0;
    for (const field of ctx.fields) {
      const n = await fuzzField(r, label, steps, ctx, field);
      if (n < 0) { cover(r, PASS, 'cut', { path: label, field: field.key, reason: 'machine budget reached' }); return; }
      cases += n;
    }
    cover(r, PASS, 'ran', { path: label, fields: ctx.fields.length, cases });
  }
}
