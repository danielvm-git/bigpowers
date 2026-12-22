// story: e86s04 e86s03
'use strict';
/*
 * The simple commands of a shell line, for the gates that judge a command by its argv
 * (deploy-gate.js, secret-scan.js). git-argv.js reads the line: quotes, chaining, substitutions and
 * nested payloads (`bash -c`, `npx`, `eval`) are its work, not repeated here.
 */
const { tokenize, expandPayloads } = require('./git-argv.js');

// Operators are tokens of their own in the reader's output; a quoted one carries a data mark.
const OPERATORS = new Set([';', '&&', '||', '|', '&', '(', ')', '\n', '`']);
const REDIRECT_MARK = '\u0002';
const DATA_MARK = '\u0001';
// A line the reader gives up on is one marker token (too deep, or read differently by shells).
const UNREADABLE = '\u0000';

/** The words of every simple command of `line` (redirects left out), or null when it cannot be read. */
function commandsOf(line) {
  const commands = [];
  let words = [];
  for (const token of [...expandPayloads(tokenize(line)), ';']) {
    if (token.startsWith(UNREADABLE)) return null;
    if (OPERATORS.has(token)) {
      if (words.length) commands.push(words);
      words = [];
    } else if (!token.startsWith(REDIRECT_MARK)) {
      words.push(token.startsWith(DATA_MARK) ? token.slice(1) : token);
    }
  }
  return commands;
}

module.exports = { commandsOf };
