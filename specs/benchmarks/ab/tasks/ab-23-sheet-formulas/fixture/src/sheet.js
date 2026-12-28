import { evaluate } from './evaluate.js';
import { REF } from './refs.js';

export function createSheet() {
  const cells = new Map();

  function check(ref) {
    if (!REF.test(ref)) throw new RangeError(`bad reference: ${ref}`);
  }

  function set(ref, input) {
    check(ref);
    if (input === '') cells.delete(ref);
    else cells.set(ref, String(input));
  }

  function get(ref) {
    check(ref);
    const input = cells.get(ref);
    if (input === undefined) return null;
    if (input.startsWith('=')) return evaluate(input.slice(1), get);
    return input.trim() !== '' && Number.isFinite(Number(input)) ? Number(input) : input;
  }

  const raw = (ref) => cells.get(ref) ?? '';

  return { set, get, raw };
}
