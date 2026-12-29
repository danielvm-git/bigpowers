import { StockError } from './errors.js';
import { createLayers } from './layers.js';

/** Processing order: date, then counts after movements, then first entry. */
export function inOrder(movements) {
  return [...movements].sort((a, b) => a.date.localeCompare(b.date)
    || Number(a.kind === 'count') - Number(b.kind === 'count') || a.seq - b.seq);
}

/** Replay one SKU. `rows` carries the booked quantity, balance and cost of each movement. */
export function replay(movements) {
  const layers = createLayers();
  const ordered = inOrder(movements);
  const lastCount = new Map(
    ordered.filter((m) => m.kind === 'count').map((m) => [m.date, m.id]));
  const rows = [];
  let newestCost = 0;
  for (const m of ordered) {
    if (m.kind === 'count' && lastCount.get(m.date) !== m.id) continue;
    let qty = m.qty;
    let cost = 0;
    if (m.kind === 'receipt') {
      newestCost = m.unitCents;
      layers.add(m.qty, m.unitCents);
    } else if (m.kind === 'issue') {
      if (layers.quantity() < m.qty) throw new StockError('shortage', { movementId: m.id });
      cost = layers.take(m.qty);
    } else {
      qty = m.qty - layers.quantity();
      if (qty > 0) layers.add(qty, newestCost);
      else cost = layers.take(-qty);
    }
    rows.push({ id: m.id, kind: m.kind, date: m.date, qty, balance: layers.quantity(), cost });
  }
  return { rows, value: layers.value(), quantity: layers.quantity() };
}
