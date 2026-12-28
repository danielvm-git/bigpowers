import { columnName, columnNumber } from './refs.js';
import { tokenize } from './tokens.js';

const split = (text) => {
  const [, c$, letters, r$, row] = text.match(/^(\$?)([A-Z]+)(\$?)([0-9]+)$/);
  return { c$, col: columnNumber(letters), r$, row: Number(row) };
};
const join = (p) => `${p.c$}${columnName(p.col)}${p.r$}${p.row}`;

export function shiftCopy(input, dCol, dRow) {
  const tokens = input.startsWith('=') ? tokenize(input.slice(1)) : null;
  if (!tokens) return input;
  const out = tokens.map((t) => {
    if (t.type !== 'ref') return t.text;
    const p = split(t.text);
    if (!p.c$) p.col += dCol;
    if (!p.r$) p.row += dRow;
    return p.col < 1 || p.row < 1 ? '#REF!' : join(p);
  });
  return `=${out.join('')}`.replace(/#REF!:(#REF!|\$?[A-Z]+\$?\d+)|\$?[A-Z]+\$?\d+:#REF!/g, '#REF!');
}

export function movedRow(row, at, n, deleting) {
  if (!deleting) return row >= at ? row + n : row;
  if (row < at) return row;
  return row < at + n ? null : row - n;
}

export function shiftRows(input, at, n, deleting) {
  const tokens = input.startsWith('=') ? tokenize(input.slice(1)) : null;
  if (!tokens) return input;
  const move = (row) => movedRow(row, at, n, deleting);
  let out = '=';
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t.type !== 'ref') { out += t.text; continue; }
    let colon = i + 1;
    while (tokens[colon]?.type === 'space') colon += 1;
    let end = colon + 1;
    while (tokens[end]?.type === 'space') end += 1;
    if (tokens[colon]?.text !== ':' || tokens[end]?.type !== 'ref') {
      const p = split(t.text);
      const row = move(p.row);
      out += row === null ? '#REF!' : join({ ...p, row });
      continue;
    }
    const a = split(t.text);
    const b = split(tokens[end].text);
    const [top, bottom] = a.row <= b.row ? [a, b] : [b, a];
    const first = move(top.row) ?? at;
    const last = move(bottom.row) ?? at - 1;
    if (first > last) out += '#REF!';
    else {
      top.row = first;
      bottom.row = last;
      out += join(a) + tokens.slice(i + 1, end).map((x) => x.text).join('') + join(b);
    }
    i = end;
  }
  return out;
}
