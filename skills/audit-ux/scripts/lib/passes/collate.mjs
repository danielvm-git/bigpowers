// FORK-015: collation pass. Seeds names that test the locale's sort order (the
// `collation` group of test-values.json), sorts the list, and compares the order with
// the locale collator (X-LIST-5). Hungarian: c < cs, o = ó < ö = ő; a naive sort puts
// every accented name last.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { locate } from '../actions.mjs';
import { anomaly, cover, runCase, shot } from '../engine.mjs';
import { settle } from '../oracles.mjs';
import { firstColumn, sameList, sortedBy } from './common.mjs';
import { seedList } from './volume.mjs';

const PASS = 'collate';

export async function run(r) {
  const names = r.values.locales?.[r.plan.locale]?.collation?.input;
  if (!names) { cover(r, PASS, 'skipped', { reason: `test-values.json has no collation group for locale '${r.plan.locale}'` }); return; }
  const lists = Object.entries(r.plan.entities).filter(([, e]) => e.list && e.seed && e.reset && e.sort);
  if (!lists.length) { cover(r, PASS, 'skipped', { reason: 'no entity has list, seed, reset and a sort target' }); return; }
  for (const [name, e] of lists) {
    const file = join(r.out, `collate-${name}.json`);
    writeFileSync(file, JSON.stringify(names));
    seedList(r, name, e, { n: names.length, values: file });
    const shown = await runCase(r, PASS, name, {}, async (h) => {
      await h.page.goto(e.list, { waitUntil: 'domcontentloaded' });
      await settle(h.page, h.ev);
      await locate(h.page, e.sort).click({ timeout: 5000 });
      await settle(h.page, h.ev, { min: 1000 });
      const order = (await firstColumn(h.page)).filter((v) => names.includes(v));
      const expected = sortedBy(order, r.plan.locale);
      if (order.length && !sameList(order, expected) && !sameList(order, [...expected].reverse())) {
        anomaly(r, PASS, 'X-LIST-5', { entity: name, shot: await shot(r, h.page, `collate-${name}`), evidence: `sorted list: ${order.join(', ')} | ${r.plan.locale} order: ${expected.join(', ')}` });
      }
      return order;
    });
    seedList(r, name, e, { n: 0 });
    cover(r, PASS, 'ran', { entity: name, shown });
  }
}
