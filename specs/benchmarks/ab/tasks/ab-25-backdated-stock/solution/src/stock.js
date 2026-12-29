import { StockError } from './errors.js';
import { replay } from './replay.js';
import { checkCents, checkDate, checkQty, checkSku } from './validate.js';

const EDITABLE = { receipt: ['qty', 'unitCents', 'date'], issue: ['qty', 'date'], count: ['qty', 'date'] };

function validate(m) {
  checkSku(m.sku);
  checkQty(m.qty, m.kind === 'count' ? 0 : 1);
  if (m.kind === 'receipt') checkCents(m.unitCents);
  checkDate(m.date);
}

export function createStock() {
  const books = [new Map()];
  let next = 1;

  const current = () => books.at(-1);

  const ofSku = (map, sku, date) => [...map.values()]
    .filter((m) => m.sku === sku && (date === undefined || m.date <= date));

  function commit(map, sku, newIssue) {
    try {
      replay(ofSku(map, sku));
    } catch (error) {
      if (error.movementId === newIssue) error.movementId = null;
      throw error;
    }
    books.push(map);
  }

  function add(input) {
    validate(input);
    const id = `m${next}`;
    const map = new Map(current()).set(id, { ...input, id, seq: next });
    commit(map, input.sku, input.kind === 'issue' ? id : undefined);
    next += 1;
    return { id };
  }

  function find(id) {
    const movement = current().get(id);
    if (!movement) throw new StockError('not_found');
    return movement;
  }

  function amend(id, changes) {
    const old = find(id);
    if (Object.keys(changes).some((k) => !EDITABLE[old.kind].includes(k))) {
      throw new StockError('invalid');
    }
    const changed = { ...old, ...changes };
    validate(changed);
    if (EDITABLE[old.kind].every((k) => changed[k] === old[k])) return;
    commit(new Map(current()).set(id, changed), old.sku);
  }

  function remove(id) {
    const { sku } = find(id);
    const map = new Map(current());
    map.delete(id);
    commit(map, sku);
  }

  function view({ date, revision = books.length - 1 } = {}) {
    if (!Number.isInteger(revision) || revision < 0 || revision >= books.length) {
      throw new StockError('invalid');
    }
    return (sku) => replay(ofSku(books[revision], sku, date));
  }

  function issueCostCents(id, options) {
    const movement = books[options?.revision ?? books.length - 1]?.get(id);
    const row = movement && view(options)(movement.sku).rows.find((r) => r.id === id);
    if (!row || row.kind === 'receipt') throw new StockError('not_found');
    return row.cost;
  }

  return {
    receive: ({ sku, qty, unitCents, date }) =>
      add({ kind: 'receipt', sku, qty, unitCents, date }),
    issue: ({ sku, qty, date }) => add({ kind: 'issue', sku, qty, date }),
    count: ({ sku, qty, date }) => add({ kind: 'count', sku, qty, date }),
    amend,
    remove,
    revision: () => books.length - 1,
    issueCostCents,
    onHand: (sku, options) => view(options)(sku).quantity,
    valueCents: (sku, options) => view(options)(sku).value,
    history: (sku, options) => view(options)(sku).rows.map(({ cost, ...row }) => row),
  };
}
