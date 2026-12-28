// FORK-015: crawl pass. Follows the links of the new screens (two levels deep) and
// opens unknown record ids: broken links, server errors, page errors and dead ends
// (X-NAV-2, X-NAV-4, X-NAV-8, X-ERR-5).
import { anomaly, cover, runCase } from '../engine.mjs';
import { rawTextHits, settle } from '../oracles.mjs';

const PASS = 'crawl';
const MAX_PAGES = 40;
const MAX_DEPTH = 2;
const SKIP = /logout|log-out|sign-?out|kijelentkez|delete|torles|törlés/i;
const UNKNOWN_IDS = ['999999999', '00000000-0000-0000-0000-000000000000'];

async function visit(r, h, url) {
  const e0 = h.ev.errors.length;
  const res = await h.page.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => null);
  await settle(h.page, h.ev);
  const facts = await h.page.evaluate(() => ({ text: document.body?.innerText ?? '', links: [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.href, text: a.innerText.trim() })),
    ways: document.querySelectorAll('a[href], button').length })).catch(() => ({ text: '', links: [], ways: 0 }));
  return { status: res?.status() ?? 0, errors: h.ev.errors.slice(e0), ...facts };
}

function judge(r, url, v, unknownId) {
  const at = { url };
  if (unknownId && v.status >= 500) anomaly(r, PASS, 'X-NAV-4', { ...at, evidence: `an unknown id answered ${v.status}, not a not-found page` });
  else if (!unknownId && (v.status >= 400 || v.errors.length)) anomaly(r, PASS, 'X-NAV-8', { ...at, evidence: v.status >= 400 ? `the link leads to a ${v.status} page` : `page error: ${v.errors[0]}` });
  if (!v.ways) anomaly(r, PASS, 'X-NAV-2', { ...at, evidence: 'the page offers no link and no button: a dead end' });
  const raw = rawTextHits(v.text);
  if (raw.length) anomaly(r, PASS, 'X-ERR-5', { ...at, evidence: `raw text on the page: ${raw.join(' | ')}` });
}

function nextLinks(r, v, origin, seen, depth) {
  return v.links.filter((l) => l.href.startsWith(origin) && !SKIP.test(l.href) && !SKIP.test(l.text) && !r.plan.never.some((n) => l.text.toLowerCase().includes(String(n).toLowerCase())))
    .map((l) => l.href.replace(/#.*$/, '')).filter((u) => !seen.has(u)).map((u) => ({ url: u, depth: depth + 1 }));
}

export async function run(r) {
  if (!r.plan.routes.length && !r.plan.id_routes.length) { cover(r, PASS, 'skipped', { reason: 'the plan lists no routes' }); return; }
  const origin = new URL(r.plan.base).origin;
  const visited = await runCase(r, PASS, 'links', {}, async (h) => {
    const queue = r.plan.routes.map((u) => ({ url: new URL(u, r.plan.base).href, depth: 0 }));
    const seen = new Set(queue.map((q) => q.url));
    let n = 0;
    while (queue.length && n < MAX_PAGES) {
      const { url, depth } = queue.shift();
      const v = await visit(r, h, url);
      n += 1;
      judge(r, url, v, false);
      if (depth < MAX_DEPTH) for (const next of nextLinks(r, v, origin, seen, depth)) { seen.add(next.url); queue.push(next); }
    }
    for (const tpl of r.plan.id_routes) {
      for (const id of UNKNOWN_IDS) { const url = new URL(tpl.replace('{id}', id), r.plan.base).href; judge(r, url, await visit(r, h, url), true); n += 1; }
    }
    return n;
  });
  cover(r, PASS, 'ran', { pages: visited });
}
