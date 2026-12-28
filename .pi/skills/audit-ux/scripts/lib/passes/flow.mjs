// FORK-015: flow pass. The interruptions of WALK-METHOD.md § Unhappy paths: double
// submit, refresh and Back after submit, leaving a changed form, an expired session,
// a bookmark opened signed out, two tabs on one record. Each case returns failing
// rules, so the sibling pass can compare two screens with the same code.
import { locate } from '../actions.mjs';
import { anomaly, caseOverrides, cover, happyPaths, outOfTime, replay, runCase } from '../engine.mjs';
import { errorChecks, pageState, rawTextHits, settle, since, watchPage } from '../oracles.mjs';
import { isMutation, submitContext } from './common.mjs';

const PASS = 'flow';
const firstFill = (steps) => steps.findIndex((s) => s.op === 'fill' || s.op === 'fillForm');

async function double(r, steps, ctx, h) {
  const ov = caseOverrides(r, steps);
  if (!(await replay(r, h, steps, { overrides: ov, until: ctx.m })).ok) return null;
  const t0 = Date.now();
  await locate(h.page, ctx.submit).dblclick({ timeout: 5000 }).catch(() => {});
  await settle(h.page, h.ev, { min: 1000 });
  const sent = since(h.ev.requests, t0).filter(isMutation(r));
  return sent.length >= 2 ? [{ rule: 'X-ONCE-1', evidence: `one double click sent ${sent.length} state-changing requests` }] : [];
}

async function afterSubmit(r, steps, ctx, h, how) {
  if (!(await replay(r, h, steps, { overrides: caseOverrides(r, steps), until: ctx.m + 1 })).ok) return null;
  const t0 = Date.now();
  if (how === 'reload') await h.page.reload({ timeout: 5000 }).catch(() => {});
  else await h.page.goBack({ timeout: 5000 }).catch(() => {});
  await settle(h.page, h.ev, { min: 500 });
  const again = since(h.ev.responses, t0).filter(isMutation(r));
  return again.length ? [{ rule: 'X-ONCE-2', evidence: `${how} after a successful submit sent it again (${again.length} request)` }] : [];
}

async function leaveByLink(r, steps, ctx, h) {
  const f = firstFill(steps);
  if (f < 0 || !(await replay(r, h, steps, { overrides: caseOverrides(r, steps), until: f + 1 })).ok) return null;
  const from = h.page.url();
  const links = await h.page.locator('nav a[href], header a[href]').filter({ visible: true }).all();
  for (const link of links) {
    const href = await link.getAttribute('href');
    if (!href || href.startsWith('#') || new URL(href, from).pathname === new URL(from).pathname) continue;
    const n0 = h.ev.dialogs.length;
    await link.click({ timeout: 3000 }).catch(() => {});
    await settle(h.page, h.ev, { min: 400 });
    const warned = h.ev.dialogs.length > n0 || (await h.page.locator('[role="dialog"], [role="alertdialog"]').filter({ visible: true }).count());
    if (h.page.url() !== from && !warned) return [{ rule: 'X-SAFE-3', evidence: `a navigation link (${href}) left the changed form without a warning` }];
    return [];
  }
  return null;
}

async function leaveByReload(r, steps, ctx, h) {
  const f = firstFill(steps);
  if (f < 0 || !(await replay(r, h, steps, { overrides: caseOverrides(r, steps), until: f + 1 })).ok) return null;
  const n0 = h.ev.dialogs.length;
  await h.page.reload({ timeout: 3000 }).catch(() => {});
  await h.page.waitForTimeout(400);
  const warned = h.ev.dialogs.slice(n0).some((d) => d.type === 'beforeunload');
  return warned ? [] : [{ rule: 'X-SAFE-3', evidence: 'reload discarded the changed form without the browser warning' }];
}

async function session(r, steps, ctx, h) {
  const ov = caseOverrides(r, steps);
  if (!(await replay(r, h, steps, { overrides: ov, until: ctx.m })).ok) return null;
  const before = await pageState(h.page);
  await h.context.clearCookies();
  const t0 = Date.now();
  await replay(r, h, steps, { overrides: ov, from: ctx.m, until: ctx.m + 1, noSettle: true });
  const typed = ctx.fields.map((f) => ({ ...f, value: ov[f.key] ?? f.value }));
  const { failures } = await errorChecks(h.page, { before, fields: typed, submit: ctx.submit, successUrl: ctx.successUrl, allow: typed.map((x) => x.value) });
  const muts = since(h.ev.responses, t0).filter(isMutation(r));
  if (muts.some((m) => m.status < 300)) return [{ rule: 'NOTE', evidence: 'the submit worked without a session cookie; check authentication with security-review' }];
  return failures.length ? [{ rule: 'X-ERR-14', evidence: `expired session on submit: ${failures.map((x) => `${x.rule} ${x.evidence}`).join('; ')}` }] : [];
}

async function bookmark(r, steps, ctx, h) {
  const target = steps[steps.length - 1].at;
  const res = await h.page.goto(target, { waitUntil: 'domcontentloaded' }).catch(() => null);
  await settle(h.page, h.ev);
  const s = await pageState(h.page);
  const ways = await h.page.locator('a[href], button, input[type="password"]').filter({ visible: true }).count();
  const raw = rawTextHits(s.text);
  if ((res && res.status() >= 500) || !ways || raw.length) return [{ rule: 'X-NAV-6', evidence: `signed out, ${target} answered ${res?.status() ?? 'nothing'} with ${ways ? 'raw text' : 'no way to sign in'}${raw.length ? `: ${raw.join(' | ')}` : ''}` }];
  return [];
}

async function twoTabs(r, steps, ctx, h) {
  const other = await h.context.newPage();
  const h2 = { page: other, ev: watchPage(other), context: h.context };
  const key = ctx.fields[0]?.key;
  if (!key) return null;
  for (const [hh, v] of [[h, 'Tab A'], [h2, 'Tab B']]) if (!(await replay(r, hh, steps, { overrides: { [key]: v }, until: ctx.m })).ok) return null;
  await replay(r, h, steps, { from: ctx.m, until: ctx.m + 1 });
  const t0 = Date.now();
  await replay(r, h2, steps, { from: ctx.m, until: ctx.m + 1 });
  const second = since(h2.ev.responses, t0).filter(isMutation(r));
  const told = (await pageState(other)).live.length;
  return second.some((m) => m.status < 300) && !told ? [{ rule: 'X-SAFE-6', evidence: 'the second tab saved over the first without a conflict message' }] : [];
}

export const FLOW_CASES = { double, reload: (r, s, c, h) => afterSubmit(r, s, c, h, 'reload'), back: (r, s, c, h) => afterSubmit(r, s, c, h, 'back'),
  leaveLink: leaveByLink, leaveReload: leaveByReload, session, bookmark, twoTabs };

export async function flowCase(r, label, steps, ctx, name) {
  const opts = name === 'bookmark' ? { storage: null } : {};
  return runCase(r, PASS, `${label}-${name}`, opts, (h) => FLOW_CASES[name](r, steps, ctx, h));
}

export async function run(r) {
  for (const [label, steps] of happyPaths(r)) {
    const ctx = submitContext(r, steps);
    if (!ctx) { cover(r, PASS, 'skipped', { path: label, reason: 'the path sends no state-changing request' }); continue; }
    const names = Object.keys(FLOW_CASES).filter((n) => n !== 'twoTabs' || (r.plan.edit_paths ?? []).includes(label));
    for (const name of names) {
      if (outOfTime(r)) { cover(r, PASS, 'cut', { path: label, at: name }); return; }
      const out = await flowCase(r, label, steps, ctx, name);
      if (out === null) { cover(r, PASS, 'note', { path: label, case: name, note: 'the case could not set up; replay stopped early' }); continue; }
      for (const f of out) {
        if (f.rule === 'NOTE') cover(r, PASS, 'note', { path: label, case: name, note: f.evidence });
        else anomaly(r, PASS, f.rule, { path: label, case: name, evidence: f.evidence });
      }
    }
    cover(r, PASS, 'ran', { path: label, cases: names });
  }
}
