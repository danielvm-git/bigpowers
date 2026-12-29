import { StockError } from './errors.js';
import { createLayers } from './layers.js';
import { checkCents, checkDate, checkQty, checkSku } from './validate.js';

export function createStock() {
  const skus = new Map();
  const movements = new Map();
  let next = 1;

  function layersOf(sku) {
    if (!skus.has(sku)) skus.set(sku, createLayers());
    return skus.get(sku);
  }

  function record(movement) {
    const id = `m${next++}`;
    movements.set(id, { id, ...movement });
    return { id };
  }

  function receive({ sku, qty, unitCents, date }) {
    checkSku(sku);
    checkQty(qty);
    checkCents(unitCents);
    checkDate(date);
    layersOf(sku).add(qty, unitCents);
    return record({ kind: 'receipt', sku, qty, unitCents, date });
  }

  function issue({ sku, qty, date }) {
    checkSku(sku);
    checkQty(qty);
    checkDate(date);
    const layers = layersOf(sku);
    if (layers.quantity() < qty) throw new StockError('shortage', { movementId: null });
    const cost = layers.take(qty);
    return record({ kind: 'issue', sku, qty, date, cost });
  }

  function issueCostCents(id) {
    const movement = movements.get(id);
    if (movement?.kind !== 'issue') throw new StockError('not_found');
    return movement.cost;
  }

  const history = (sku) => {
    let balance = 0;
    return [...movements.values()].filter((m) => m.sku === sku).map((m) => {
      balance += m.kind === 'receipt' ? m.qty : -m.qty;
      return { id: m.id, kind: m.kind, date: m.date, qty: m.qty, balance };
    });
  };

  return {
    receive, issue, issueCostCents, history,
    onHand: (sku) => layersOf(sku).quantity(),
    valueCents: (sku) => layersOf(sku).value(),
  };
}
