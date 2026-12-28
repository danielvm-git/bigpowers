export class Failure {
  constructor(code) { this.code = code; }
}

export const fail = (code) => { throw new Failure(code); };

export function toNumber(value) {
  if (value === null) return 0;
  if (typeof value === 'string') fail('#VALUE!');
  return Number(value);
}

export function toText(value) {
  if (value === null) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return String(value);
}

const rank = { number: 0, string: 1, boolean: 2 };
const blankAs = { number: 0, string: '', boolean: false };

export function compare(a, b) {
  const x = a ?? blankAs[typeof (b ?? 0)];
  const y = b ?? blankAs[typeof x];
  if (typeof x !== typeof y) return rank[typeof x] - rank[typeof y];
  const [l, r] = typeof x === 'string' ? [x.toLowerCase(), y.toLowerCase()] : [x, y];
  return l < r ? -1 : l > r ? 1 : 0;
}
