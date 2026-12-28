// FORK-015: state pass. Seeds one record per status and lists the actions each
// detail screen offers. A disabled action without a reason fails X-ROLE-2; whether an
// action fits its state is the agent's call, so the matrix goes to coverage.json.
import { anomaly, cover, outOfTime, runCase, shot } from '../engine.mjs';
import { settle } from '../oracles.mjs';
import { seedList } from './volume.mjs';

const PASS = 'state';

const actionsOn = (page) => page.evaluate(() => [...document.querySelectorAll('main button, main [role="button"]')].map((b) => {
  const described = (b.getAttribute('aria-describedby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.innerText ?? '').join(' ').trim();
  const disabled = b.disabled || b.getAttribute('aria-disabled') === 'true';
  return { name: b.innerText.trim() || b.getAttribute('aria-label') || '', disabled, reason: b.title || described || '' };
}));

async function oneState(r, name, e, status) {
  seedList(r, name, e, { n: 1, status });
  return runCase(r, PASS, `${name}-${status}`, {}, async (h) => {
    await h.page.goto(e.list, { waitUntil: 'domcontentloaded' });
    await settle(h.page, h.ev);
    const link = h.page.locator('table tbody tr a[href], [role="row"] a[href]').first();
    if (!(await link.count())) return { status, note: 'no record link on the list' };
    await link.click();
    await settle(h.page, h.ev);
    const actions = await actionsOn(h.page);
    const file = await shot(r, h.page, `state-${name}-${status}`);
    for (const a of actions.filter((x) => x.disabled && !x.reason)) anomaly(r, PASS, 'X-ROLE-2', { entity: name, state: status, shot: file, evidence: `"${a.name}" is disabled with no reason shown` });
    return { status, url: h.page.url(), actions };
  });
}

export async function run(r) {
  const withStates = Object.entries(r.plan.entities).filter(([, e]) => e.list && e.seed && e.reset && e.states?.length);
  if (!withStates.length) { cover(r, PASS, 'skipped', { reason: 'no entity lists states with seed and reset commands' }); return; }
  for (const [name, e] of withStates) {
    const matrix = [];
    for (const status of e.states) {
      if (outOfTime(r)) { cover(r, PASS, 'cut', { entity: name, at: status }); return; }
      matrix.push(await oneState(r, name, e, status));
    }
    seedList(r, name, e, { n: 0 });
    cover(r, PASS, 'ran', { entity: name, matrix, judge: 'the agent checks each action against its state (X-ROLE-2)' });
  }
}
