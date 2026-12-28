// FORK-015: volume pass. Seeds each list at 0, 3 and 300 records and measures what
// the user meets: the empty state, pagination, the total, sort speed and order
// across pages (X-LIST, X-SPEED-2). Screenshots go to shots/ for the agent's look.
import { locate } from '../actions.mjs';
import { anomaly, cover, outOfTime, runCase, shot } from '../engine.mjs';
import { settle } from '../oracles.mjs';
import { runCommand } from '../plan.mjs';
import { firstColumn, localeTag } from './common.mjs';

const PASS = 'volume';
const VOLUMES = [0, 3, 300];
const MAX_ROWS = 100;
const NEXT = /^(next|következő|›|»|>)$/i;

export function seedList(r, name, e, vars) {
  runCommand(e.reset, { entity: name, n: '', values: '', status: '' });
  if (vars.n !== 0 || vars.values) runCommand(e.seed, { entity: name, n: '', values: '', status: '', ...vars });
}

function listFacts(page) {
  return page.evaluate(() => {
    const main = document.querySelector('main') ?? document.body;
    const clone = main.cloneNode(true);
    clone.querySelectorAll('nav, header, thead, h1, h2, button, a, script, style').forEach((n) => n.remove());
    const outside = main.cloneNode(true);
    outside.querySelectorAll('table, [role="grid"], [role="table"], ul, ol, script, style').forEach((n) => n.remove());
    const rows = document.querySelectorAll('table tbody tr').length || Math.max(0, document.querySelectorAll('[role="row"]').length - 1) || document.querySelectorAll('main [role="listitem"], main li').length;
    return { rows, leftover: clone.innerText.trim(), outside: outside.innerText };
  });
}

async function sortTiming(page) {
  await page.evaluate(() => {
    window.__auxEvents = [];
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__auxEvents.push(e.duration); }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
  });
  const before = (await firstColumn(page)).join('|');
  return { before, t0: Date.now() };
}

async function checkSort(r, name, e, h) {
  const { before, t0 } = await sortTiming(h.page);
  await locate(h.page, e.sort).click({ timeout: 5000 });
  let elapsed = null;
  while (Date.now() - t0 < 5000) {
    if ((await firstColumn(h.page)).join('|') !== before) { elapsed = Date.now() - t0; break; }
    await h.page.waitForTimeout(50);
  }
  const worst = Math.max(0, ...(await h.page.evaluate(() => window.__auxEvents ?? []).catch(() => [])));
  if (elapsed !== null && elapsed > 1000) anomaly(r, PASS, 'X-LIST-7', { entity: name, n: 300, evidence: `sorting 300 records took ${elapsed} ms` });
  if (worst > 200) anomaly(r, PASS, 'X-SPEED-2', { entity: name, n: 300, evidence: `the sort click blocked the page for ${Math.round(worst)} ms${worst > 500 ? ' (over 500 ms: P1)' : ''}` });
  await settle(h.page, h.ev);
  return { elapsed, worst };
}

async function checkAcrossPages(r, name, h) {
  const p1 = await firstColumn(h.page);
  const next = h.page.getByRole('link', { name: NEXT }).or(h.page.getByRole('button', { name: NEXT })).first();
  if (!p1.length || !(await next.count())) return;
  await next.click({ timeout: 5000 }).catch(() => {});
  await settle(h.page, h.ev);
  const p2 = await firstColumn(h.page);
  if (!p2.length) return;
  const cmp = new Intl.Collator(localeTag(r.plan.locale)).compare;
  const asc = cmp(p1[0], p1[p1.length - 1]) <= 0;
  const ok = asc ? cmp(p1[p1.length - 1], p2[0]) <= 0 : cmp(p1[p1.length - 1], p2[0]) >= 0;
  if (!ok) anomaly(r, PASS, 'X-LIST-5', { entity: name, evidence: `the sort breaks across pages: page 1 ends "${p1[p1.length - 1]}", page 2 starts "${p2[0]}"` });
}

async function atVolume(r, name, e, n) {
  seedList(r, name, e, { n });
  return runCase(r, PASS, `${name}-${n}`, {}, async (h) => {
    await h.page.goto(e.list, { waitUntil: 'domcontentloaded' });
    await settle(h.page, h.ev);
    const load = await h.page.evaluate(() => Math.round(performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd ?? 0));
    const f = await listFacts(h.page);
    const file = await shot(r, h.page, `volume-${name}-${n}`);
    const at = { entity: name, n, shot: file };
    if (n === 0 && f.leftover.length < 5) anomaly(r, PASS, 'X-LIST-1', { ...at, evidence: 'at 0 records the list shows no message and no way to add one' });
    if (n >= 300 && f.rows > MAX_ROWS) anomaly(r, PASS, 'X-LIST-3', { ...at, evidence: `${f.rows} rows render at once; no pagination` });
    if (n >= 300 && !new RegExp(`(^|\\D)${n}(\\D|$)`).test(f.outside)) anomaly(r, PASS, 'X-LIST-4', { ...at, evidence: `the total ${n} shows nowhere on the list` });
    let sort = null;
    if (n >= 300 && e.sort) { sort = await checkSort(r, name, e, h); await checkAcrossPages(r, name, h); }
    return { n, rows: f.rows, loadMs: load, sort };
  });
}

export async function run(r) {
  const lists = Object.entries(r.plan.entities).filter(([, e]) => e.list && e.seed && e.reset);
  if (!lists.length) { cover(r, PASS, 'skipped', { reason: 'no entity has list, seed and reset commands in the plan' }); return; }
  for (const [name, e] of lists) {
    const metrics = [];
    for (const n of r.plan.volumes ?? VOLUMES) {
      if (outOfTime(r)) { cover(r, PASS, 'cut', { entity: name, at: n }); return; }
      metrics.push(await atVolume(r, name, e, n));
    }
    runCommand(e.reset, { entity: name, n: '', values: '', status: '' });
    cover(r, PASS, 'ran', { entity: name, metrics });
  }
}
