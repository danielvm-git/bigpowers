const PATTERNS = [
  ['space', /\s+/y],
  ['error', /#(?:DIV\/0!|VALUE!|REF!|NAME\?|CYCLE!|PARSE!)/y],
  ['string', /"(?:[^"]|"")*"/y],
  ['number', /[0-9]+(?:\.[0-9]+)?/y],
  ['ref', /\$?[A-Z]+\$?[1-9][0-9]*(?![A-Za-z0-9])/y],
  ['name', /[A-Za-z]+/y],
  ['op', /<>|<=|>=|[-+*/^&=<>():,]/y],
];

/** Every token including spaces, so a rewrite can keep the text. Null when a part is unknown. */
export function tokenize(source) {
  const tokens = [];
  let at = 0;
  while (at < source.length) {
    let found = null;
    for (const [type, pattern] of PATTERNS) {
      pattern.lastIndex = at;
      const match = pattern.exec(source);
      if (match) { found = { type, text: match[0] }; break; }
    }
    if (!found) return null;
    tokens.push(found);
    at += found.text.length;
  }
  return tokens;
}
