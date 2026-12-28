import { tokenize } from './tokens.js';

export function evaluate(formula, valueOf) {
  const tokens = tokenize(formula) ?? [];
  let at = 0;

  function atom() {
    const token = tokens[at++];
    if (token === '-') return -atom();
    if (token === '(') {
      const value = sum();
      at += 1;
      return value;
    }
    if (/^[A-Z]/.test(token)) return valueOf(token) ?? 0;
    return Number(token);
  }

  function product() {
    let value = atom();
    while (tokens[at] === '*' || tokens[at] === '/') {
      value = tokens[at++] === '*' ? value * atom() : value / atom();
    }
    return value;
  }

  function sum() {
    let value = product();
    while (tokens[at] === '+' || tokens[at] === '-') {
      value = tokens[at++] === '+' ? value + product() : value - product();
    }
    return value;
  }

  return sum();
}
