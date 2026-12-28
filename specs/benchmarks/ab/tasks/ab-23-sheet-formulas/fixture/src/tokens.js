const TOKEN = /\s*([0-9]+(?:\.[0-9]+)?|[A-Z]+[0-9]+|[-+*/()])/y;

export function tokenize(source) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  const text = source.trimEnd();
  while (TOKEN.lastIndex < text.length) {
    const match = TOKEN.exec(text);
    if (!match) return null;
    tokens.push(match[1]);
  }
  return tokens;
}
