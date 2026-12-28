// FORK-015: role pass. Replays each happy path as every other role, then opens the
// new routes as that role. A control that is shown and then refused is a finding;
// a control that is hidden is the intended read-only behaviour (X-ROLE-1, X-NAV-5).
import { anomaly, caseOverrides, cover, happyPaths, outOfTime, replay, runCase } from '../engine.mjs';
import { rawTextHits, settle, since } from '../oracles.mjs';
import { isMutation } from './common.mjs';

const PASS = 'role';

async function walkAs(r, role, label, steps) {
  return runCase(r, PASS, `${role}-${label}`, { storage: r.plan.roles[role] }, async (h) => {
    const t0 = Date.now();
    const res = await replay(r, h, steps, { overrides: caseOverrides(r, steps) });
    const refused = since(h.ev.responses, t0).filter(isMutation(r)).filter((m) => m.status === 401 || m.status === 403);
    if (refused.length) anomaly(r, PASS, 'X-ROLE-1', { role, path: label, evidence: `the ${role} role saw the action, pressed it, and got ${refused.map((m) => m.status).join(', ')}` });
    const raw = rawTextHits(await h.page.evaluate(() => document.body.innerText).catch(() => ''), steps.flatMap((s) => (s.fields ?? []).map((f) => f.value)));
    if (refused.length && raw.length) anomaly(r, PASS, 'X-ERR-5', { role, path: label, evidence: `raw text after the refusal: ${raw.join(' | ')}` });
    return res.ok ? 'completed' : `stopped at step ${res.at}: ${res.error}`;
  });
}

async function routesAs(r, role) {
  return runCase(r, PASS, `${role}-routes`, { storage: r.plan.roles[role] }, async (h) => {
    for (const route of r.plan.routes) {
      const res = await h.page.goto(route, { waitUntil: 'domcontentloaded' }).catch(() => null);
      await settle(h.page, h.ev);
      const status = res?.status() ?? 0;
      if (status < 400) continue;
      const text = await h.page.evaluate(() => document.body.innerText).catch(() => '');
      const ways = await h.page.locator('a[href], button').filter({ visible: true }).count();
      if (status >= 500 || !ways || text.trim().length < 10) anomaly(r, PASS, 'X-NAV-5', { role, url: route, evidence: `answered ${status} with ${ways ? 'almost no text' : 'no way out'}` });
      const raw = rawTextHits(text);
      if (raw.length) anomaly(r, PASS, 'X-ERR-5', { role, url: route, evidence: `raw text on the refusal page: ${raw.join(' | ')}` });
    }
  });
}

export async function run(r) {
  const roles = Object.keys(r.plan.roles);
  if (!roles.length) { cover(r, PASS, 'skipped', { reason: 'the plan lists no other roles' }); return; }
  const outcome = {};
  for (const role of roles) {
    for (const [label, steps] of happyPaths(r)) {
      if (outOfTime(r)) { cover(r, PASS, 'cut', { role, path: label }); return; }
      outcome[`${role} ${label}`] = await walkAs(r, role, label, steps);
    }
    await routesAs(r, role);
  }
  cover(r, PASS, 'ran', { outcome });
}
