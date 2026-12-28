import { evaluate } from './evaluate.js';
import { parse } from './parse.js';
import { columnNumber, REF } from './refs.js';
import { movedRow, shiftCopy, shiftRows } from './rewrite.js';
import { Failure } from './values.js';

export function createSheet() {
  let cells = new Map();

  function check(ref) {
    if (!REF.test(ref)) throw new RangeError(`bad reference: ${ref}`);
  }

  /** Value of a cell, evaluating along the current path so cycles can be marked. */
  function compute(ref, state) {
    const input = cells.get(ref);
    if (input === undefined) return null;
    if (!input.startsWith('=')) {
      return input.trim() !== '' && Number.isFinite(Number(input)) ? Number(input) : input;
    }
    const seen = state.path.indexOf(ref);
    if (seen >= 0) {
      for (const member of state.path.slice(seen)) state.cyclic.add(member);
      throw new Failure('#CYCLE!');
    }
    state.path.push(ref);
    const tree = parse(input.slice(1));
    let result;
    try {
      if (!tree) throw new Failure('#PARSE!');
      result = evaluate(tree, (other) => {
        const value = compute(other, state);
        if (typeof value === 'string' && value.startsWith('#') && isError(other)) {
          throw new Failure(value);
        }
        return value;
      }) ?? 0;
    } catch (error) {
      if (!(error instanceof Failure)) throw error;
      result = error.code;
      state.errors.add(ref);
    }
    state.path.pop();
    if (state.cyclic.has(ref)) {
      state.errors.add(ref);
      return '#CYCLE!';
    }
    return result;

    function isError(other) { return state.errors.has(other); }
  }

  function get(ref) {
    check(ref);
    return compute(ref, { path: [], cyclic: new Set(), errors: new Set() });
  }

  const snapshot = () => new Map([...cells.keys()].map((ref) => [ref, get(ref)]));

  function write(ref, input) {
    const before = snapshot();
    if (input === '') cells.delete(ref);
    else cells.set(ref, String(input));
    const after = snapshot();
    return [...new Set([...before.keys(), ...after.keys()])]
      .filter((r) => !Object.is(before.get(r) ?? null, after.get(r) ?? null)).sort();
  }

  function set(ref, input) {
    check(ref);
    return write(ref, input);
  }

  const raw = (ref) => cells.get(ref) ?? '';

  function copy(from, to) {
    check(from);
    check(to);
    const [, c1, r1] = from.match(REF);
    const [, c2, r2] = to.match(REF);
    return write(to, shiftCopy(raw(from), columnNumber(c2) - columnNumber(c1), r2 - r1));
  }

  function rows(at, n, deleting) {
    const next = new Map();
    for (const [ref, input] of cells) {
      const [, letters, row] = ref.match(REF);
      const moved = movedRow(Number(row), at, n, deleting);
      if (moved !== null) next.set(`${letters}${moved}`, shiftRows(input, at, n, deleting));
    }
    cells = next;
  }

  return {
    set, get, raw, copy,
    insertRows: (at, n = 1) => rows(at, n, false),
    deleteRows: (at, n = 1) => rows(at, n, true),
  };
}
