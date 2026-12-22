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

// A program on the heredoc's line that runs what it reads. `run.sh` is a file name, `/bin/sh` is a shell.
const RUNS_STDIN = /(?<![.\w-])(?:(?:ba|z|da|k|a|fi)?sh|eval|source|ssh|su|sudo|xargs|parallel|tmux|screen|script)(?![\w.-])|(?:^|\s)\.\s/;
const HEREDOC = /^(.*?<<-?[ \t]*(['"]?)([\w.-]+)\2(?![\w'"]).*)\n([\s\S]*?)(?=^\t*\3(?:\)|$))/gm;

/**
 * `line` without the heredoc bodies that are only data: a document or a commit message that quotes
 * `git commit` runs nothing. The reader takes every body as commands, which is right for a guard that
 * blocks, but a gate that must also read folders and files would then stop harmless commands. A body
 * stays when a shell reads it, or when it is unquoted and holds a substitution.
 */
function withoutHeredocText(line) {
  if (!line.includes('<<')) return line;
  return line.replace(HEREDOC, (all, opening, quote, _word, body) => {
    const runs = RUNS_STDIN.test(opening) || (!quote && /\$\(|`/.test(body));
    return runs ? all : `${opening}\n`;
  });
}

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

module.exports = { commandsOf, withoutHeredocText };
