// FORK-015: odd-data pass. Seeds records whose names are the text test values, then
// opens the list and the first details: stored values MUST show unchanged, no script
// runs, no raw token shows, no row breaks (X-FORM-7, X-ERR-5, X-LIST-11, X-LIST-12).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { anomaly, cover, outOfTime, runCase, shot } from '../engine.mjs';
import { rawTextHits, settle } from '../oracles.mjs';
import { entriesFor, expand } from '../values.mjs';
import { normalise, short } from './common.mjs';
import { seedList } from './volume.mjs';

const PASS = 'odd';
const DETAILS = 3;

const rowHeights = (page) => page.evaluate(() => [...document.querySelectorAll('table tbody tr, [role="row"]')].map((r) => r.getBoundingClientRect().height)).catch(() => []);

function judgeList(r, name, values, text, heights, alerts, file) {
  const at = { entity: name, shot: file };
  if (alerts.length) anomaly(r, PASS, 'X-FORM-7', { ...at, evidence: `a stored value ran as script on the list: alert "${alerts[0].message}" (hand to security-review)` });
  const page = normalise(text);
  const missing = values.filter((v) => normalise(v) && !page.includes(normalise(v)));
  if (missing.length) anomaly(r, PASS, 'X-FORM-7', { ...at, evidence: `${missing.length} stored values do not show as stored, e.g. ${missing.slice(0, 4).map((v) => short(v, 30)).join(', ')}` });
  const raw = rawTextHits(text, values);
  if (raw.length) anomaly(r, PASS, 'X-LIST-12', { ...at, evidence: `raw text on the list: ${raw.join(' | ')}` });
  const sorted = [...heights].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  if (median && sorted[sorted.length - 1] > median * 3) anomaly(r, PASS, 'X-LIST-11', { ...at, evidence: `a row is ${Math.round(sorted[sorted.length - 1])} px tall against a median of ${Math.round(median)} px` });
}

async function openDetails(r, name, h) {
  const links = await h.page.locator('table tbody tr a[href], [role="row"] a[href]').all();
  for (const link of links.slice(0, DETAILS)) {
    const own = (await link.innerText().catch(() => '')).trim();
    const href = await link.getAttribute('href');
    await h.page.goto(href, { waitUntil: 'domcontentloaded' }).catch(() => {});
    await settle(h.page, h.ev);
    const raw = rawTextHits(await h.page.evaluate(() => document.body.innerText).catch(() => ''), [own]);
    if (raw.length) anomaly(r, PASS, 'X-LIST-12', { entity: name, url: href, evidence: `raw text on the detail page: ${raw.join(' | ')}` });
    await h.page.goBack().catch(() => {});
  }
}

export async function run(r) {
  const lists = Object.entries(r.plan.entities).filter(([, e]) => e.list && e.seed && e.reset);
  if (!lists.length) { cover(r, PASS, 'skipped', { reason: 'no entity has list, seed and reset commands in the plan' }); return; }
  const values = entriesFor(r.values, 'text', r.plan.locale).map(expand).filter((v) => v.trim());
  for (const [name, e] of lists) {
    if (outOfTime(r)) { cover(r, PASS, 'cut', { entity: name }); return; }
    const file = join(r.out, `odd-values-${name}.json`);
    writeFileSync(file, JSON.stringify(values));
    seedList(r, name, e, { n: values.length, values: file });
    await runCase(r, PASS, name, {}, async (h) => {
      await h.page.goto(e.list, { waitUntil: 'domcontentloaded' });
      await settle(h.page, h.ev);
      const text = await h.page.evaluate(() => document.body.innerText);
      judgeList(r, name, values, text, await rowHeights(h.page), h.ev.dialogs.filter((d) => d.type === 'alert'), await shot(r, h.page, `odd-${name}`));
      await openDetails(r, name, h);
    });
    seedList(r, name, e, { n: 0 });
    cover(r, PASS, 'ran', { entity: name, values: values.length });
  }
}
