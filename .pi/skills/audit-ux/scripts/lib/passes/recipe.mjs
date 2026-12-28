// FORK-015: recipe pass. Replays the agent's trigger recipes for business errors
// (a duplicate tax number, a client with invoices) and records whether each error
// code was reached and how the screen showed it. Feeds the error-code
// reconciliation (WALK-METHOD.md); a reached error shown badly is a finding.
import { anomaly, caseOverrides, cover, outOfTime, replay, runCase } from '../engine.mjs';
import { pageState, rawTextHits, settle } from '../oracles.mjs';
import { runCommand } from '../plan.mjs';
import { submitContext } from './common.mjs';

const PASS = 'recipe';
const GENERIC = /(an )?error occurred|something went wrong|unknown error|hiba történt|ismeretlen hiba|váratlan hiba|^error$|^hiba$/i;

function captureBodies(page, api) {
  const bodies = [];
  page.on('response', async (res) => {
    const u = new URL(res.url());
    if (!u.pathname.startsWith(api) || ['GET', 'HEAD', 'OPTIONS'].includes(res.request().method())) return;
    const body = await res.json().catch(() => null);
    bodies.push({ status: res.status(), code: body?.code ?? body?.error?.code ?? body?.type ?? null });
  });
  return bodies;
}

function shownAs(before, after, values) {
  const changed = after.text !== before.text || after.live.length || after.invalid.length;
  if (!changed) return 'none';
  const said = `${after.live.join(' ')} ${after.text}`;
  if (rawTextHits(after.text, values).length || after.live.some((l) => GENERIC.test(l.trim()))) return 'generic';
  return after.live.length || after.invalid.length ? (GENERIC.test(said.trim()) ? 'generic' : 'well') : 'generic';
}

async function oneRecipe(r, rec) {
  const steps = r.paths.get(rec.path);
  const ctx = steps && submitContext(r, steps);
  if (!ctx) return { id: rec.id, code: rec.code, reached: false, shown: 'n/a', note: `path ${rec.path} is missing or sends no request` };
  if (rec.reset && r.plan.entities[rec.reset]?.reset) runCommand(r.plan.entities[rec.reset].reset, { entity: rec.reset, n: '', values: '', status: '' });
  return runCase(r, PASS, rec.id, {}, async (h) => {
    const bodies = captureBodies(h.page, r.plan.api);
    let before = null;
    let ov = {};
    for (let k = 0; k < (rec.repeat ?? 1); k += 1) {
      ov = caseOverrides(r, steps, rec.set ?? {});
      if (!(await replay(r, h, steps, { overrides: ov, until: ctx.m })).ok) return { id: rec.id, code: rec.code, reached: false, shown: 'n/a', note: 'replay stopped' };
      before = await pageState(h.page);
      await replay(r, h, steps, { overrides: ov, from: ctx.m, until: ctx.m + 1 });
      await settle(h.page, h.ev, { min: 400 });
    }
    const last = bodies[bodies.length - 1];
    const reached = Boolean(last) && (rec.code ? last.code === rec.code : last.status === rec.status);
    const shown = reached ? shownAs(before, await pageState(h.page, ctx.fields), Object.values(ov)) : 'n/a';
    if (reached && shown !== 'well') anomaly(r, PASS, rec.rule ?? 'X-ERR-6', { recipe: rec.id, code: rec.code, evidence: `error ${rec.code} was reached and shown ${shown === 'none' ? 'not at all' : 'generically or raw'}` });
    return { id: rec.id, code: rec.code, reached, shown, status: last?.status ?? null, got: last?.code ?? null };
  });
}

export async function run(r) {
  if (!r.plan.recipes.length) { cover(r, PASS, 'skipped', { reason: 'the plan has no trigger recipes' }); return; }
  for (const rec of r.plan.recipes) {
    if (outOfTime(r)) { cover(r, PASS, 'cut', { recipe: rec.id }); return; }
    r.reconciliation.push(await oneRecipe(r, rec));
  }
  cover(r, PASS, 'ran', { recipes: r.plan.recipes.length });
}
