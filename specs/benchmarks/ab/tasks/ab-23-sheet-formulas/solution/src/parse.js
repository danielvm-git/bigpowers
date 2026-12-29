import { tokenize } from './tokens.js';

const LEVELS = [['=', '<>', '<', '<=', '>', '>='], ['&'], ['+', '-'], ['*', '/']];

export function parse(source) {
  const all = tokenize(source);
  if (!all) return null;
  const tokens = all.filter((t) => t.type !== 'space');
  let at = 0;
  const peek = () => tokens[at]?.text;
  const fail = () => { throw new SyntaxError('parse'); };
  const expect = (text) => { if (tokens[at++]?.text !== text) fail(); };

  function atom() {
    const token = tokens[at++] ?? fail();
    if (token.type === 'number') return { kind: 'value', value: Number(token.text) };
    if (token.type === 'string') {
      return { kind: 'value', value: token.text.slice(1, -1).replaceAll('""', '"') };
    }
    if (token.type === 'error') return { kind: 'error', value: token.text };
    if (token.type === 'ref') {
      if (peek() !== ':') return { kind: 'ref', ref: token.text };
      at += 1;
      const to = tokens[at++];
      if (to?.type === 'error') return { kind: 'error', value: to.text };
      if (to?.type !== 'ref') fail();
      return { kind: 'range', from: token.text, to: to.text };
    }
    if (token.type === 'name') {
      const name = token.text.toUpperCase();
      if (peek() !== '(') {
        if (name === 'TRUE' || name === 'FALSE') return { kind: 'value', value: name === 'TRUE' };
        fail();
      }
      at += 1;
      const args = [];
      if (peek() !== ')') do { args.push(binary(0)); } while (peek() === ',' && ++at);
      expect(')');
      return { kind: 'call', name, args };
    }
    if (token.text !== '(') fail();
    const inner = binary(0);
    expect(')');
    return { kind: 'group', inner };
  }

  function unary() {
    if (peek() !== '-') return atom();
    at += 1;
    return { kind: 'negate', inner: unary() };
  }

  function power() {
    const left = unary();
    if (peek() !== '^') return left;
    at += 1;
    return { kind: 'binary', op: '^', left, right: power() };
  }

  function binary(level) {
    if (level === LEVELS.length) return power();
    let left = binary(level + 1);
    while (LEVELS[level].includes(peek())) {
      const op = tokens[at++].text;
      left = { kind: 'binary', op, left, right: binary(level + 1) };
    }
    return left;
  }

  try {
    const tree = binary(0);
    return at === tokens.length ? tree : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}
