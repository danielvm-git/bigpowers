import { columnName, columnNumber } from './refs.js';
import { compare, fail, toNumber, toText } from './values.js';

const finite = (n) => (Number.isFinite(n) ? n : fail('#DIV/0!'));
const OPERATORS = {
  '+': (a, b) => finite(toNumber(a) + toNumber(b)),
  '-': (a, b) => finite(toNumber(a) - toNumber(b)),
  '*': (a, b) => finite(toNumber(a) * toNumber(b)),
  '/': (a, b) => finite(toNumber(a) / toNumber(b)),
  '^': (a, b) => finite(toNumber(a) ** toNumber(b)),
  '&': (a, b) => toText(a) + toText(b),
  '=': (a, b) => compare(a, b) === 0,
  '<>': (a, b) => compare(a, b) !== 0,
  '<': (a, b) => compare(a, b) < 0,
  '<=': (a, b) => compare(a, b) <= 0,
  '>': (a, b) => compare(a, b) > 0,
  '>=': (a, b) => compare(a, b) >= 0,
};
const AGGREGATES = {
  SUM: (n) => n.reduce((a, b) => a + b, 0),
  COUNT: (n) => n.length,
  MIN: (n) => (n.length ? Math.min(...n) : 0),
  MAX: (n) => (n.length ? Math.max(...n) : 0),
  AVERAGE: (n) => (n.length ? n.reduce((a, b) => a + b, 0) / n.length : fail('#DIV/0!')),
};

const corner = (ref) => {
  const [, letters, row] = ref.replaceAll('$', '').match(/^([A-Z]+)([0-9]+)$/);
  return [columnNumber(letters), Number(row)];
};

function cellsOf(node) {
  const [c1, r1] = corner(node.from);
  const [c2, r2] = corner(node.to);
  const out = [];
  for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r += 1) {
    for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c += 1) out.push(columnName(c) + r);
  }
  return out;
}

export function evaluate(node, valueOf) {
  const run = (n) => evaluate(n, valueOf);
  switch (node.kind) {
    case 'value': return node.value;
    case 'error': return fail(node.value);
    case 'ref': return valueOf(node.ref.replaceAll('$', ''));
    case 'range': return fail('#VALUE!');
    case 'group': return run(node.inner);
    case 'negate': return -toNumber(run(node.inner)) + 0;
    case 'binary': {
      const left = run(node.left);
      return OPERATORS[node.op](left, run(node.right));
    }
    default: return call(node, run, valueOf);
  }
}

function call({ name, args }, run, valueOf) {
  if (name === 'IF') {
    if (args.length < 2 || args.length > 3) fail('#VALUE!');
    if (toNumber(run(args[0]))) return run(args[1]);
    return args.length === 3 ? run(args[2]) : false;
  }
  if (name === 'IFERROR') {
    if (args.length !== 2) fail('#VALUE!');
    try { return run(args[0]); } catch { return run(args[1]); }
  }
  if (!Object.hasOwn(AGGREGATES, name)) fail('#NAME?');
  if (!args.length) fail('#VALUE!');
  const numbers = args.flatMap((arg) => {
    if (arg.kind !== 'range' && arg.kind !== 'ref') return [toNumber(run(arg))];
    const refs = arg.kind === 'ref' ? [arg.ref.replaceAll('$', '')] : cellsOf(arg);
    return refs.map(valueOf).filter((v) => typeof v === 'number');
  });
  return finite(AGGREGATES[name](numbers));
}
