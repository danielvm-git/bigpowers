// FORK-015: words pass. Collects the interface strings of each happy path and the
// new routes, then flags glossary-avoided terms (X-WORD-1) and English interface words
// on a non-English screen (X-WORD-4). The agent judges every hit.
import { perform, withOverrides } from '../actions.mjs';
import { anomaly, caseOverrides, cover, happyPaths, runCase } from '../engine.mjs';
import { settle } from '../oracles.mjs';

const PASS = 'words';
const ENGLISH = ['save', 'cancel', 'delete', 'submit', 'edit', 'error', 'loading', 'back', 'next', 'previous', 'search', 'close', 'required',
  'invalid', 'settings', 'logout', 'login', 'sign in', 'sign out', 'yes', 'no', 'products', 'customers', 'clients', 'invoices', 'add', 'new', 'success', 'failed'];
const SELECTOR = 'button, a, label, h1, h2, h3, th, legend, [role="alert"], [role="status"], [role="tab"], option, summary, nav';

const collect = (page) => page.evaluate((sel) => [...document.querySelectorAll(sel)].flatMap((e) => e.innerText.split('\n')).map((t) => t.trim()).filter(Boolean), SELECTOR).catch(() => []);

async function strings(r) {
  const found = new Set();
  for (const [label, steps] of happyPaths(r)) {
    await runCase(r, PASS, label, {}, async (h) => {
      const ov = caseOverrides(r, steps);
      for (const step of steps) {
        await perform(h.page, withOverrides(step, ov), r.plan.base).catch(() => {});
        await settle(h.page, h.ev, { min: 50, quiet: 150 });
        for (const s of await collect(h.page)) found.add(s);
      }
    });
  }
  await runCase(r, PASS, 'routes', {}, async (h) => {
    for (const route of r.plan.routes) {
      await h.page.goto(route, { waitUntil: 'domcontentloaded' }).catch(() => {});
      await settle(h.page, h.ev);
      for (const s of await collect(h.page)) found.add(s);
    }
  });
  return [...found];
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function run(r) {
  const all = await strings(r);
  for (const g of r.plan.glossary ?? []) {
    for (const avoid of g.avoid ?? []) {
      const re = new RegExp(`(^|[^\\p{L}])${escape(avoid)}`, 'iu');
      const hits = all.filter((s) => re.test(s));
      if (hits.length) anomaly(r, PASS, 'X-WORD-1', { term: g.term, avoid, evidence: `"${avoid}" where the glossary says "${g.term}": ${hits.slice(0, 3).map((h) => `"${h}"`).join(', ')}` });
    }
  }
  if (r.plan.locale !== 'en') {
    const english = all.filter((s) => s.split(/\s+/).length <= 3 && ENGLISH.includes(s.toLowerCase().replace(/[.…!:]+$/, '')));
    if (english.length) anomaly(r, PASS, 'X-WORD-4', { evidence: `English interface words on a ${r.plan.locale} screen: ${[...new Set(english)].slice(0, 6).map((h) => `"${h}"`).join(', ')}` });
  }
  cover(r, PASS, 'ran', { strings: all.length });
}
