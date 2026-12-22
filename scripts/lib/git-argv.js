#!/usr/bin/env node
// story: BUG-2026-11-03-guard-git-flag-normalize
// story: e94s04
'use strict';
/*
 * Normalize git argv before applying the guard-git deny rules (#184).
 *
 * Literal substring matching misses `git -C repo reset --hard`,
 * `git reset -q --hard` and `git checkout -- .`: the destructive tokens are
 * still there, only their position or a global flag changed. This module
 * tokenizes the command (quote-aware), finds every `git` invocation, strips
 * the global options before the subcommand, and decides on (subcommand, args).
 *
 * extensions/omp-hooks.ts holds the same rules in TypeScript;
 * scripts/test-guard-git-normalize.js fails if the two disagree on any row.
 *
 * Rule table (keep in sync with the TS port). A long option also matches a unique prefix that git
 * accepts (`--har` is `--hard`), and program names match in any case (macOS file systems ignore it):
 *   reset     block on --hard
 *   clean     block when any short flag carries `f` (-f, -fd, -fdx) or --force
 *   branch    block on -D, or on --delete together with --force/-f
 *   checkout  block on -f/--force, or on a whole-tree pathspec (`.`, `./`, `:/`, `*`)
 *   restore   block on --worktree, or on a whole-tree pathspec unless only --staged is restored
 *   switch    block on -f/--force/--discard-changes
 *   push      block on -f/--force/+refspec/--mirror (a lease does not excuse a bare force), and on a
 *             push refspec, mirror or push.default=matching|upstream set with -c
 *   config    block a write to alias.*, include.path, remote.*.push, remote.*.mirror or a wide
 *             push.default; `git -c alias.*`, `-c include.path` and GIT_CONFIG* assignments are blocked
 *             too: an alias runs any command
 *   protected outside land mode: a push whose target is main or master (also HEAD or @ from main,
 *             --all, a glob, or no refspec from main), and a commit on main or master; the branch is
 *             the one checked out where the command runs (the session, or a `cd` / `git -C` target)
 *   runs      the commands of `rebase --exec`, `submodule foreach` and `bisect run` are judged too
 *   gh pr merge          block (except --help and --disable-auto in flag position): the PR merge goes through
 *                        scripts/merge-pr.sh, which checks the risk tier and the CI lock (e94s04)
 *   gh api <merge call>  block a pull request merge endpoint, the branch merges endpoint and the
 *                        GraphQL mutations mergePullRequest, mergeBranch, enablePullRequestAutoMerge,
 *                        enqueuePullRequest; the path is decoded and normalized first
 *
 * The command is split at operators glued to words (`a;b`, a newline); comments are dropped, redirects
 * are taken out of argv, and substitutions and heredoc bodies are read as commands of their own; the
 * payloads of shells, `eval`, `env -S`, command runners (`watch`, `ssh`, `su`, ...), here-strings, pipes
 * and redirects into a shell are expanded, so where a command sits does not matter
 * (BUG-2026-12-20-guard-argv-bypass-separators).
 *
 * CLI:  node git-argv.js --command "<shell command>" | --stdin  → `block: <reason>` or `allow`
 *       GIT_BIGPOWERS_LAND=1 in the environment allows the protected rules (scripts/land-branch.sh);
 *       GIT_GUARD_BRANCH names the session's branch for them, GIT_GUARD_CWD the session's directory.
 * Exit: 0 allow, 10 block, 2 usage error.
 */

// Global options that consume the next token as their value. Any other leading `-` token is a
// global option without a value: git adds options (--no-advice, --attr-source=), and an unknown one
// must not be read as the subcommand.
const VALUE_FLAGS = new Set([
  '-C', '-c', '--exec-path', '--git-dir', '--work-tree', '--namespace',
  '--super-prefix', '--config-env',
]);
const SEPARATORS = new Set([';', '&&', '||', '|', '&', '(', ')', '\n', '`']);
const OPERATOR_CHARS = new Set([';', '&', '|', '(', ')', '`']);
// Programs that run a command string given with -c, from a here-string, a pipe or a redirect.
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash', 'mksh', 'yash', 'posh', 'fish',
  'csh', 'tcsh', 'script']);
// Programs that run a command string given as an argument: every multi-word argument is a payload.
const RUNNERS = new Set(['watch', 'su', 'flock', 'tmux', 'screen', 'ssh', 'pwsh', 'powershell', 'parallel',
  'npx', 'npm']);
// Programs that run the next program unchanged; a shell after them still reads the pipe.
const WRAPPERS = new Set(['sudo', 'doas', 'env', 'command', 'exec', 'nohup', 'time', 'timeout', 'nice',
  'stdbuf', 'xargs', 'unbuffer']);
// `. file` and `source file` run a here-string, a pipe or a redirect.
const STDIN_SOURCES = new Set(['.', 'source']);
const MAX_PAYLOAD_DEPTH = 3;
// Marks a payload left unread at the depth limit: the command is blocked, not allowed.
const TOO_DEEP = '\u0000too-deep';
// Marks a command whose quotes different shells read differently: blocked too.
const UNSURE = '\u0000unsure';
const multiWord = (t) => /\s/.test(t);

const ANSI_ESCAPES = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', v: '\v' };

/** The character for code point `hex`, or '' when it is out of range. */
function fromHex(hex) {
  const code = parseInt(hex, 16);
  return code <= 0x10ffff ? String.fromCodePoint(code) : '';
}

/** One backslash escape inside $'...' starting after the backslash at `i`: [text, last index used]. */
function ansiEscape(command, i) {
  const c = command[i + 1];
  if (c in ANSI_ESCAPES) return [ANSI_ESCAPES[c], i + 1];
  const width = { x: 2, u: 4, U: 8 }[c];
  const hex = width && new RegExp(`^[0-9a-fA-F]{1,${width}}`).exec(command.slice(i + 2, i + 2 + width));
  if (hex) return [fromHex(hex[0]), i + 1 + hex[0].length];
  const oct = /^[0-7]{1,3}/.exec(command.slice(i + 1, i + 4));
  if (oct) return [String.fromCharCode(parseInt(oct[0], 8)), i + oct[0].length];
  return c === undefined ? ['', i] : [c, i + 1];
}

// --- Reader ------------------------------------------------------------------------------------
// One reader decides where every quote, expansion and command ends. A `$(...)` is read by the same
// readCommands() that reads the command line, so its end cannot drift from its content.

// More nesting than this is not read: the command is blocked, not allowed.
const MAX_NESTING = 64;
// A redirect is one token, `REDIRECT op REDIRECT target`, moved behind the words of its command: the
// words alone are the argv, whatever stood between them.
const REDIRECT = '\u0002';
const REDIRECT_OP = /^(?:&>>|&>|<<<|<<-|<<|<>|<&-|<&|<|>>|>&-|>&|>\||>)/;
const isRedirect = (token) => token !== undefined && token[0] === REDIRECT;
const redirectOp = (token) => token.split(REDIRECT)[1];
const redirectTarget = (token) => token.slice(token.indexOf(REDIRECT, 1) + 1);
// The file descriptor glued to a redirect (`2>`, `{fd}>`) belongs to the operator, not to argv.
const REDIRECT_FD = /^(\d+|\{[A-Za-z_]\w*(\[[^\]]*\])?\})$/;
// `${name:-word}` and its siblings: the operators whose word is text, not a pattern.
const PARAMETER_WORD = /[!#]?(?:\w+|[@*#?$!-])(?:\[[^\]]*\])?:?[-=+?]/y;
// Words after which bash still expects a command, so `case` after them opens a case statement.
const BEFORE_COMMAND = new Set(['if', 'then', 'else', 'elif', 'while', 'until', 'do', '{', '!', 'time']);

/** A quote or an expansion that never ends: bash runs nothing from it, readScript() reads it as text. */
class Unterminated extends Error {}
/** The command cannot be read with certainty; `mark` is the token that makes classify() block. */
class Unreadable extends Error {
  constructor(mark) { super('unreadable command'); this.mark = mark; }
}

/** Counts work, so that nested unterminated quotes cannot make the reader run for minutes. */
function tick(ctx) {
  ctx.steps += 1;
  if (ctx.steps > ctx.limit) throw new Unreadable(TOO_DEEP);
}

function append(list, items) {
  for (const item of items) list.push(item);
}

/** Up to three characters from `i` without line continuations; next[k] is the index after character k. */
function ahead(command, i) {
  let text = '';
  const next = [];
  for (let j = i; text.length < 3 && j < command.length;) {
    if (text && command.startsWith('\\\n', j)) { j += 2; continue; }
    text += command[j];
    j += 1;
    next.push(j);
  }
  return { text, next };
}

function newState(ctx, command, literal, nested) {
  return {
    ctx, command, literal,
    at: 0,           // index of the construct being read
    tokens: [],
    word: null,      // null: no word in progress
    from: 0,         // index where the word starts
    op: null,        // redirect operator waiting for its target
    redirects: [],   // redirects of the current command
    bodies: [],      // token lists of the substitutions in the current command
    heredocs: [],    // heredocs whose body starts after the next newline
    // Inside `$(...)`: what is open, and what the next word is, to tell a case pattern's `)` from the end.
    nest: nested ? { open: [], expect: 'command' } : null,
  };
}

/** Adds text to the word in progress; `i` is where the text starts in the command. */
function addText(st, i, text) {
  if (st.word === null) { st.word = ''; st.from = i; }
  st.word += text;
}

/** Ends the word in progress before index `i`: a redirect target, or a word of argv. */
function endWord(st, i) {
  if (st.word === null) return;
  if (st.op !== null) {
    st.redirects.push(REDIRECT + st.op + REDIRECT + st.word);
    st.op = null;
  } else {
    if (st.nest) noteWord(st.nest, st.command.slice(st.from, i).replace(/\\\n/g, ''));
    append(st.tokens, braceWords(st.word).map(asData));
  }
  st.word = null;
}

/** Ends the command before index `i`: its redirects, then its substitutions as commands in a subshell. */
function endCommand(st, i) {
  endWord(st, i);
  st.op = null;
  append(st.tokens, st.redirects);
  for (const body of st.bodies) {
    st.tokens.push('\n', '(');
    append(st.tokens, body);
    st.tokens.push(')');
  }
  st.redirects = [];
  st.bodies = [];
}

/** Follows `case WORD in PATTERN) ... esac` through the words of a substitution. */
function noteWord(nest, word) {
  const inCase = nest.open[nest.open.length - 1] === 'case';
  if (nest.expect === 'subject') nest.expect = 'in';
  else if (nest.expect === 'in') nest.expect = word === 'in' ? 'pattern' : 'argument';
  else if (word === 'esac' && inCase && nest.expect !== 'argument') { nest.open.pop(); nest.expect = 'argument'; }
  else if (nest.expect !== 'command') return;
  else if (word === 'case') { nest.open.push('case'); nest.expect = 'subject'; }
  else if (!BEFORE_COMMAND.has(word)) nest.expect = 'argument';
}

/** Follows the operator at `i` through a substitution. Returns true for the `)` that ends it. */
function noteOperator(st, op, i) {
  const { nest, command } = st;
  const top = nest.open[nest.open.length - 1];
  if (op === '(') {
    const extglob = i > 0 && '?*+@!'.includes(command[i - 1]);
    if (nest.expect === 'pattern' && !extglob) return false; // `(pattern)`
    nest.open.push(nest.expect === 'pattern' ? 'pattern' : '(');
    if (nest.expect !== 'pattern') nest.expect = command[i - 1] === '=' ? 'argument' : 'command';
  } else if (op === ')') {
    if (top === undefined) return true;
    if (top !== 'case') { nest.open.pop(); nest.expect = top === 'pattern' ? 'pattern' : 'command'; return false; }
    if (nest.expect !== 'pattern') throw new Unreadable(UNSURE);
    nest.expect = 'command';
  } else if (top === 'case' && op === ';' && /[;&]/.test(ahead(command, i).text[1] ?? '')) {
    nest.expect = 'pattern';
  } else if (nest.expect === 'command' || nest.expect === 'argument') {
    nest.expect = 'command';
  }
  return false;
}

/** Index of the single quote that ends a string started before `from`. */
function singleEnd(command, from) {
  const end = command.indexOf("'", from);
  if (end < 0) throw new Unterminated();
  return end;
}

/** `$'...'` with its text starting at `from`: { text, end }. */
function readAnsi(command, from) {
  let text = '';
  for (let i = from; i < command.length; i++) {
    if (command[i] === "'") return { text, end: i };
    if (command[i] !== '\\') { text += command[i]; continue; }
    const [escaped, last] = ansiEscape(command, i);
    text += escaped;
    i = last;
  }
  throw new Unterminated();
}

/** `"..."` with its text starting at `from`: { text, end }. Its substitutions are added to st.bodies. */
function readDouble(st, from) {
  const { command } = st;
  let text = '';
  for (let i = from; i < command.length; i++) {
    tick(st.ctx);
    const c = command[i];
    if (c === '"') return { text, end: i };
    if (c === '\\') {
      const next = command[i + 1];
      if (next === '\n') { i += 1; continue; }
      if (next !== undefined && '"\\$`'.includes(next)) { text += next; i += 1; continue; }
    }
    const found = readExpansion(st, i, true);
    text += found ? found.text : c;
    if (found) i = found.end;
  }
  throw new Unterminated();
}

/**
 * The expansion that starts at `i`: { text, end }, or null when none does. The commands of a
 * substitution go to st.bodies and `$()` stands for its output in the word. `quoted`: inside "...".
 */
function readExpansion(st, i, quoted) {
  const { ctx, command } = st;
  const c = command[i];
  if (c !== '$' && c !== '`' && c !== '<' && c !== '>') return null;
  if (ctx.depth >= MAX_NESTING) throw new Unreadable(TOO_DEEP);
  ctx.depth += 1;
  try {
    if (c === '`') return readBackticks(st, i + 1, quoted);
    const { text, next } = ahead(command, i);
    // `$$` is the process id: the character after it starts nothing with that `$`.
    if (text.startsWith('$$')) return { text: '$$', end: next[1] - 1 };
    if (text === '$((') return readArithmetic(st, next[2]) ?? readSubshell(st, next[1], next[2]);
    if (text.startsWith('$(') || (!quoted && /^[<>]\(/.test(text))) {
      const end = readSubstitution(st, next[1]);
      // An empty substitution leaves nothing: `g$()it` is `git`.
      return { text: end === next[1] ? '' : `${c}()`, end };
    }
    if (text.startsWith('$[')) return { text: '$(())', end: readCounted(st, next[1], '[', ']') };
    if (text.startsWith('${')) return readParameter(st, i, next[1], quoted);
    return null;
  } finally {
    ctx.depth -= 1;
  }
}

/** Reads the commands of a `$(` or `<(` that start at `from`; returns the index of its `)`. */
function readSubstitution(st, from) {
  const inner = newState(st.ctx, st.command, new Set(), true);
  const end = readCommands(inner, from);
  st.bodies.push(inner.tokens);
  return end;
}

/** `` `...` `` with its text starting at `from`: only a backslash hides the closing backtick. */
function readBackticks(st, from, quoted) {
  const { command } = st;
  let end = from;
  while (end < command.length && command[end] !== '`') end += command[end] === '\\' ? 2 : 1;
  if (end >= command.length) throw new Unterminated();
  const script = command.slice(from, end).replace(quoted ? /\\([`\\$"])/g : /\\([`\\$])/g, '$1');
  st.bodies.push(readScript(st.ctx, script));
  return { text: script === '' ? '' : '$()', end };
}

/**
 * `((...))` with its text starting at `from`, or null when the parentheses are nested subshells. bash
 * decides by counting parentheses, so this does too.
 */
function readArithmetic(st, from) {
  const { text } = ahead(st.command, countedEnd(st, from, '(', ')'));
  if (text[1] !== ')') return null;
  return { text: '$(())', end: ahead(st.command, readCounted(st, from, '(', ')')).next[1] - 1 };
}

/** `$((a); b)`: a substitution that starts with a subshell; its commands start at `from`. */
function readSubshell(st, from, inner) {
  const counted = countedEnd(st, countedEnd(st, inner, '(', ')') + 1, '(', ')');
  return { text: '$()', end: sameEnd(counted, () => readSubstitution(st, from)) };
}

/** The end of an arithmetic expression, with the substitutions in it. */
function readCounted(st, from, open, close) {
  return sameEnd(countedEnd(st, from, open, close), () => readPair(st, from, open, close, true, true));
}

/** The end that `read` finds, when it is the one bash finds by counting. Unsure otherwise. */
function sameEnd(counted, read) {
  let end = -1;
  try { end = read(); } catch (error) { if (!(error instanceof Unterminated)) throw error; }
  if (end !== counted) throw new Unreadable(UNSURE);
  return end;
}

/** Index of the `close` that balances the `open` before `from`: only quotes hide a bracket. */
function countedEnd(st, from, open, close) {
  const { command } = st;
  let depth = 1;
  for (let i = from; i < command.length; i++) {
    tick(st.ctx);
    const c = command[i];
    if (c === '\\') i += 1;
    else if (c === "'") i = singleEnd(command, i + 1);
    else if (c === '"') i = readDouble({ ...st, bodies: [] }, i + 1).end;
    else if (c === open) depth += 1;
    else if (c === close) depth -= 1;
    if (depth === 0) return i;
  }
  throw new Unterminated();
}

/** `${...}` at `start` with its text at `from`. */
function readParameter(st, start, from, quoted) {
  const { ctx, command } = st;
  // `${ command; }` and `${|command; }` run commands (bash 5.3, ksh).
  if (/[\s|]/.test(command[from] ?? '')) {
    const end = readPair({ ...st, bodies: [] }, from, '{', '}', quoted, false);
    st.bodies.push(readScript(ctx, command.slice(from, end).replace(/^\|/, '')));
    return { text: '$()', end };
  }
  PARAMETER_WORD.lastIndex = from;
  const word = PARAMETER_WORD.test(command) ? PARAMETER_WORD.lastIndex : -1;
  const end = readPair(st, from, null, '}', quoted, quoted && word >= 0);
  // Unquoted, the words of `${x:-gh pr merge 1}` become words of the command line.
  if (!quoted && word >= 0 && /\s/.test(command.slice(word, end))) st.bodies.push(readScript(ctx, command.slice(word, end)));
  return { text: command.slice(start, end + 1), end };
}

/**
 * Index of the `close` that ends text started before `from`; `open` (or null) nests. `quoted`: inside
 * "...". `expands`: single quotes do not stop expansions there, and shells disagree on whether they quote.
 */
function readPair(st, from, open, close, quoted, expands) {
  const { command } = st;
  let depth = 0;
  for (let i = from; i < command.length; i++) {
    tick(st.ctx);
    const c = command[i];
    if (c === '\\') i += 1;
    else if (c === close) { if (depth === 0) return i; depth -= 1; }
    else if (c === open) depth += 1;
    else if (c === '"') i = readDouble(st, i + 1).end;
    else if (c === "'") i = expands ? readExpandingSingle(st, i + 1, close) : singleEnd(command, i + 1);
    else if (!expands && c === '$' && command[i + 1] === "'") i = readAnsi(command, i + 2).end;
    else i = readExpansion(st, i, quoted)?.end ?? i;
  }
  throw new Unterminated();
}

/** A single-quoted part where expansions still run. Unsure when dropping the quotes would move the end. */
function readExpandingSingle(st, from, close) {
  const end = singleEnd(st.command, from);
  for (let i = from; i < end; i++) {
    const c = st.command[i];
    if (c === close || c === '"' || c === '\\') throw new Unreadable(UNSURE);
    i = readExpansion(st, i, true)?.end ?? i;
    if (i >= end) throw new Unreadable(UNSURE);
  }
  return end;
}

/** The delimiter of the heredoc `op` whose word starts at or after `from`; returns the last index used. */
function readHeredocStart(st, op, from) {
  const { command } = st;
  let j = from;
  while (command[j] === ' ' || command[j] === '\t' || command.startsWith('\\\n', j)) j += command[j] === '\\' ? 2 : 1;
  const start = j;
  let delim = '';
  while (j < command.length && !/[\s;&|()<>]/.test(command[j])) {
    const c = command[j];
    if (c === '"' || c === "'") {
      // A quoted part of the delimiter may hold spaces and operators (`<<'E O F'`).
      let stop = j + 1;
      while (stop < command.length && command[stop] !== c) stop += c === '"' && command[stop] === '\\' ? 2 : 1;
      if (stop >= command.length) throw new Unterminated();
      const part = command.slice(j + 1, stop);
      delim += c === '"' ? part.replace(/\\\n/g, '').replace(/\\(["\\$`])/g, '$1') : part;
      j = stop + 1;
    } else if (command.startsWith("$'", j)) {
      const { text, end } = readAnsi(command, j + 2);
      delim += text;
      j = end + 1;
    } else if (c === '\\') {
      if (command[j + 1] !== '\n') delim += command[j + 1] ?? '';
      j += 2;
    } else {
      delim += c;
      j += 1;
    }
  }
  // bash takes an expansion in the delimiter as text, and a delimiter with a newline never matches.
  if (/[\n`]|\$\{/.test(delim) || (delim.endsWith('$') && command[j] === '(')) throw new Unreadable(UNSURE);
  st.redirects.push(REDIRECT + op + REDIRECT + delim);
  if (j > start) st.heredocs.push({ delim, strip: op === '<<-' });
  return j - 1;
}

/** The bodies of the pending heredocs, read as scripts of their own; returns the last index used. */
function readHeredocBodies(st, from) {
  const { command } = st;
  let pos = from;
  for (const { delim, strip } of st.heredocs) {
    const lines = [];
    while (pos < command.length) {
      const nl = command.indexOf('\n', pos);
      const end = nl < 0 ? command.length : nl;
      const raw = command.slice(pos, end);
      const line = strip ? raw.replace(/^\t+/, '') : raw;
      // Inside `$(...)` bash also ends the body at `EOF)` and reads the rest of that line.
      if (st.nest && line !== delim && line.startsWith(delim) && line.includes(')', delim.length)) {
        pos = end - (line.length - delim.length);
        break;
      }
      pos = Math.min(end + 1, command.length);
      if (line === delim) break;
      lines.push(raw);
    }
    st.tokens.push('(');
    append(st.tokens, readScript(st.ctx, lines.join('\n')));
    st.tokens.push(')', '\n');
  }
  st.heredocs = [];
  return pos - 1;
}

/** True when the next word starts a command: only there is `((` arithmetic (in Python text it is not). */
function startsCommand(st) {
  const last = st.tokens[st.tokens.length - 1];
  return st.word === null && st.op === null
    && (last === undefined || SEPARATORS.has(last) || BEFORE_COMMAND.has(last) || last === 'for');
}

/** A quoted string, an expansion or `((...))` at `i`: adds it to the word; returns its last index, or -1. */
function readQuoted(st, i) {
  const { command } = st;
  const c = command[i];
  if (c === "'") {
    const end = singleEnd(command, i + 1);
    addText(st, i, command.slice(i + 1, end));
    return end;
  }
  let found = null;
  if (c === '"') found = readDouble(st, i + 1);
  else if (c === '$' || c === '(') {
    const { text, next } = ahead(command, i);
    if (text.startsWith("$'")) found = readAnsi(command, next[1]);
    // $"..." is a locale string: bash reads it as a double-quoted string.
    else if (text.startsWith('$"')) found = readDouble(st, next[1]);
    else if (text.startsWith('((') && startsCommand(st)) found = readArithmetic(st, next[1]);
  }
  found = found ?? readExpansion(st, i, false);
  if (!found) return -1;
  addText(st, i, found.text);
  return found.end;
}

/** A redirect operator at `i`: returns its last index (for a heredoc, the end of the delimiter), or -1. */
function readRedirect(st, i) {
  const { text, next } = ahead(st.command, i);
  // A heredoc whose delimiter never ends is read as a plain redirect.
  const op = st.literal.has(i) && text.startsWith('<<') ? '<' : REDIRECT_OP.exec(text)?.[0];
  if (!op) return -1;
  const fd = st.word !== null && st.op === null && op[0] !== '&' && REDIRECT_FD.test(st.command.slice(st.from, i).replace(/\\\n/g, ''));
  if (fd) st.word = null; else endWord(st, i);
  if (op === '<<' || op === '<<-') return readHeredocStart(st, op, next[op.length - 1]);
  // `>&-` closes a descriptor and takes no target: in `>&-git push` the next word is the program.
  if (op.endsWith('-')) st.redirects.push(REDIRECT + op + REDIRECT);
  else st.op = op;
  return next[op.length - 1] - 1;
}

/** The operator at `i`: [token, last index]. `&&` and `||` are two characters; `|&` is a pipe. */
function readOperator(command, i) {
  const { text, next } = ahead(command, i);
  const pair = text.slice(0, 2);
  if (pair === '&&' || pair === '||') return [pair, next[1] - 1];
  return pair === '|&' ? ['|', next[1] - 1] : [command[i], i];
}

/** Consumes the construct at `i`; returns the index of its last character, or -1 at the closing `)`. */
function consume(st, i) {
  const { command } = st;
  const c = command[i];
  if (c === '\\') {
    const next = command[i + 1];
    if (next !== undefined && next !== '\n') addText(st, i, next);
    return next === undefined ? i : i + 1;
  }
  // A comment runs to the end of the line; a quote inside it opens nothing.
  if (c === '#' && st.word === null) {
    const nl = command.indexOf('\n', i);
    return nl < 0 ? command.length - 1 : nl - 1;
  }
  if (!st.literal.has(i)) {
    const end = readQuoted(st, i);
    if (end >= 0) return end;
  } else if (c === '"' || c === "'") return i;
  if (c === '<' || c === '>' || c === '&') {
    const end = readRedirect(st, i);
    if (end >= 0) return end;
  }
  if (c === '\n' || OPERATOR_CHARS.has(c)) {
    const [op, last] = readOperator(command, i);
    endCommand(st, i);
    if (st.nest && noteOperator(st, op, i)) return -1;
    st.tokens.push(op);
    return c === '\n' && st.heredocs.length ? readHeredocBodies(st, i + 1) : last;
  }
  if (/\s/.test(c)) endWord(st, i); else addText(st, i, c);
  return i;
}

/** Reads commands into st.tokens. Inside `$(...)` it returns the index of the closing parenthesis. */
function readCommands(st, from) {
  const { command } = st;
  for (let i = from; i < command.length; i++) {
    tick(st.ctx);
    st.at = i;
    const last = consume(st, i);
    if (last < 0) {
      // Shells disagree on where the body of a heredoc that is still open here starts.
      if (st.heredocs.length) throw new Unreadable(UNSURE);
      return i;
    }
    i = last;
  }
  if (st.nest) throw new Unterminated();
  endCommand(st, command.length);
  return command.length;
}

/**
 * The tokens of a whole script. bash rejects a script with an unterminated quote, but the text may be
 * prose (a heredoc body, an argument): the opening character is then read as text, so that it cannot
 * hide what follows it.
 */
function readScript(ctx, command) {
  const literal = new Set();
  for (;;) {
    const st = newState(ctx, command, literal, false);
    try {
      readCommands(st, 0);
      return st.tokens;
    } catch (error) {
      if (!(error instanceof Unterminated) || literal.has(st.at)) throw error;
      literal.add(st.at);
    }
  }
}

/**
 * The words and operators of a command. Unquoted operators and newlines are tokens of their own even
 * when glued to a word, so `git status;git push -f` is two commands. Redirects follow the words of
 * their command; substitutions and heredoc bodies follow as commands in parentheses, so a `cd` in
 * them stays there. A command that cannot be read with certainty is one TOO_DEEP or UNSURE token.
 */
function tokenize(command) {
  try {
    return readScript({ steps: 0, limit: 2e6 + 50 * command.length, depth: 0 }, command);
  } catch (error) {
    if (error instanceof Unreadable) return [error.mark];
    throw error;
  }
}

// A word can only spell an operator through quotes or escapes (`';'`, `\|`): it is data, so it is
// marked and never splits a command. Real operators are pushed by consume() and are never marked.
const DATA_MARK = '\u0001';
const asData = (word) => (SEPARATORS.has(word) || isRedirect(word) ? DATA_MARK + word : word);
// The argv of a command ends at an operator or at the first of its redirects.
const endsArgv = (token) => SEPARATORS.has(token) || isRedirect(token);

const MAX_BRACE_WORDS = 256;

/** The first `{a,b}` group of a word that holds a comma at its own level: { start, end, parts }, or null. */
function braceGroup(word) {
  for (let s = 0; s < word.length; s++) {
    if (word[s] !== '{') continue;
    let depth = 0;
    const cuts = [s];
    for (let e = s; e < word.length; e++) {
      if (word[e] === '{') depth += 1;
      else if (word[e] === ',' && depth === 1) cuts.push(e);
      else if (word[e] === '}' && --depth === 0) {
        if (cuts.length === 1) break;
        cuts.push(e);
        return { start: s, end: e, parts: cuts.slice(1).map((c, k) => word.slice(cuts[k] + 1, c)) };
      }
    }
  }
  return null;
}

/** Brace expansion of a word, nested groups included (`{{gh,},}` is `gh`); too many words mark TOO_DEEP. */
function braceWords(word) {
  if (/\s/.test(word)) return [word];
  const out = [];
  const expand = (w) => {
    const g = braceGroup(w);
    if (!g) { out.push(w); return; }
    for (const part of g.parts) {
      if (out.length > MAX_BRACE_WORDS) return;
      expand(w.slice(0, g.start) + part + w.slice(g.end + 1));
    }
  };
  expand(word);
  if (out.length > MAX_BRACE_WORDS) return [TOO_DEEP];
  return out.filter((w) => w !== '');
}

const baseName = (token) => token.split('/').pop().toLowerCase();

/** True when a shell glob (`g[h]`, `g?t`) can match `name`. */
function globMatches(glob, name) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    const end = c === '[' ? glob.indexOf(']', i + 1) : -1;
    if (c === '*') re += '.*';
    else if (c === '?') re += '.';
    else if (end > i) { re += `[${glob.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`; i = end; }
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  try { return new RegExp(`^${re}$`).test(name); } catch { return true; }
}

/** True when the token runs `name` (`git`, `/usr/bin/git`, `GIT`, `g[i]t`). */
function isProgram(token, name) {
  if (isRedirect(token)) return false;
  const base = baseName(token);
  return base === name || (/[*?[]/.test(base) && globMatches(base, name));
}

/** True when `arg` is the long option `full` or a prefix git accepts for it (`--har` for `--hard`). */
function longOpt(arg, full) {
  const name = arg.split('=')[0];
  return name === full || (name.startsWith('--') && name.length >= 4 && full.startsWith(name));
}
const hasLong = (args, full) => args.some((a) => longOpt(a, full));

/** Start and end of argv (exclusive) of the command segment of every token, in one pass. */
function segments(tokens) {
  const starts = new Array(tokens.length);
  const ends = new Array(tokens.length);
  let start = 0;
  for (let i = 0; i <= tokens.length; i++) {
    if (i < tokens.length && !SEPARATORS.has(tokens[i])) { starts[i] = start; continue; }
    let end = i;
    while (end > start && isRedirect(tokens[end - 1])) end -= 1;
    for (let k = start; k < i; k++) ends[k] = end;
    if (i < tokens.length) { starts[i] = i; ends[i] = i; }
    start = i + 1;
  }
  return { starts, ends };
}

/** Index of the `-c` payload of a shell invocation starting at `i`, skipping `--`; -1 if none. */
function shellPayloadIndex(tokens, i, end) {
  for (let j = i + 1; j < end; j++) {
    if (!/^-[A-Za-z]*c[A-Za-z]*$/.test(tokens[j])) continue;
    let k = j + 1;
    while (tokens[k] === '--') k += 1;
    return k < end ? k : -1;
  }
  return -1;
}

/** The string `env -S`, `env -iS`, `env --split-string` splits into a command, or undefined. */
function envSplitString(tokens, i, end) {
  for (let j = i + 1; j < end; j++) {
    const t = tokens[j];
    if (t === '--split-string' || /^-[A-Za-z]*S$/.test(t)) return tokens[j + 1];
    if (t.startsWith('--split-string=')) return t.slice('--split-string='.length);
    const glued = /^-[A-Za-z]*S(.+)$/.exec(t);
    if (glued) return glued[1];
  }
  return undefined;
}

/** Index of the program word of the segment starting at `start`, after `VAR=value` assignments. */
function programIndex(tokens, start, end) {
  let k = start;
  while (k < end - 1 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[k])) k += 1;
  return k;
}

/**
 * What a program at `i` runs from text: { payloads, stdin } or null. `stdin` is true for a shell that
 * reads a pipe, a redirect or a process substitution (its commands are other words of the line).
 */
function payloadOf(tokens, i, seg) {
  if (isRedirect(tokens[i])) return null;
  const name = baseName(tokens[i]);
  const source = STDIN_SOURCES.has(tokens[i]);
  if (name !== 'eval' && name !== 'env' && !RUNNERS.has(name) && !SHELLS.has(name) && !source) return null;
  const start = seg.starts[i];
  const end = seg.ends[i];
  const rest = tokens.slice(i + 1, end);
  // eval and the runners join their arguments into one command string.
  if (name === 'eval' || RUNNERS.has(name)) return { payloads: rest.length ? [rest.join(' ')] : [], stdin: false };
  if (name === 'env') {
    const split = envSplitString(tokens, i, end);
    if (split !== undefined) return { payloads: [split], stdin: false };
  }
  if (!SHELLS.has(name) && !source) return null;
  const at = source ? -1 : shellPayloadIndex(tokens, i, end);
  if (at >= 0) return { payloads: [tokens[at]], stdin: false };
  const redirects = [];
  for (let k = end; isRedirect(tokens[k]); k++) redirects.push(tokens[k]);
  const here = redirects.filter((t) => redirectOp(t) === '<<<');
  if (here.length) return { payloads: here.map(redirectTarget), stdin: false };
  // A shell reads its standard input when it is the program of its segment (or follows wrappers
  // such as sudo or timeout) and that segment reads a pipe, a redirect or a process substitution.
  const program = programIndex(tokens, start, end);
  const leads = i === program || WRAPPERS.has(baseName(tokens[program]));
  const redirected = redirects.some((t) => ['<', '<>', '<&'].includes(redirectOp(t))) || rest.some((t) => t.startsWith('<('));
  const piped = tokens[start - 1] === '|' && (!source || tokens[i + 1] === '/dev/stdin');
  return { payloads: [], stdin: leads && (piped || redirected) };
}

/**
 * The value of a `name=value` word when it holds more than one word (`GIT_SSH_COMMAND='gh pr merge 1'`,
 * `-c core.pager='...'`): such values are often run as commands, so they are read as commands too.
 */
function assignedText(token) {
  const m = /^[A-Za-z_][\w.-]*=([\s\S]*\s[\s\S]*)$/.exec(token);
  return m ? m[1] : null;
}

/** True when some token starts a payload that was not read. */
function hasPayload(tokens) {
  const seg = segments(tokens);
  if (tokens.some(assignedText)) return true;
  return tokens.some((_, i) => {
    const found = payloadOf(tokens, i, seg);
    return Boolean(found && (found.payloads.length || found.stdin));
  });
}

/** Tokens of every payload (`bash -c`, `eval`, `env -S`, runners, here-strings, pipes), as further commands. */
function expandPayloads(tokens, depth = MAX_PAYLOAD_DEPTH) {
  if (depth === 0) return hasPayload(tokens) ? [...tokens, '\n', TOO_DEEP] : tokens;
  const out = tokens.slice();
  const payloads = tokens.map(assignedText).filter(Boolean);
  const seg = segments(tokens);
  for (let i = 0; i < tokens.length; i++) {
    const found = payloadOf(tokens, i, seg);
    if (!found) continue;
    payloads.push(...found.payloads);
    // A shell reading a pipe or a redirect: every multi-word token of the line may be a command.
    if (found.stdin) append(payloads, tokens.map((t) => (isRedirect(t) ? redirectTarget(t) : t)).filter(multiWord));
  }
  for (const payload of new Set(payloads)) {
    if (!SEPARATORS.has(payload)) append(out, ['\n', ...expandPayloads(tokenize(payload), depth - 1)]);
  }
  return out;
}

/** The config entry a global option sets (`-c key=value`, `-ckey=value`, `--config-env=key=ENV`), or null. */
function configEntry(tokens, j) {
  const opt = tokens[j];
  if (opt === '-c' || opt === '--config-env') return endsArgv(tokens[j + 1]) ? '' : tokens[j + 1] ?? '';
  if (opt.startsWith('--config-env=')) return opt.slice('--config-env='.length);
  if (opt.startsWith('-c')) return opt.slice(2);
  return null;
}

/** The subcommand index after `git` and its global options, and the config entries they set. */
function skipGlobalOptions(tokens, j) {
  const config = [];
  while (j < tokens.length) {
    const opt = tokens[j];
    if (endsArgv(opt) || !opt.startsWith('-')) break;
    const entry = configEntry(tokens, j);
    if (entry !== null) config.push(entry);
    j += VALUE_FLAGS.has(opt) && j + 1 < tokens.length && !endsArgv(tokens[j + 1]) ? 2 : 1;
  }
  return { j, config };
}

/** The directories `-C` options move git to, in order. */
function gitDirs(tokens, from, to) {
  const dirs = [];
  for (let j = from; j < to; j++) if (tokens[j] === '-C' && j + 1 < to) dirs.push(tokens[j + 1]);
  return dirs;
}

/**
 * Every { sub, args, config, dirs } git invocation in the token stream. `dirs` lists the directory
 * changes before it (a `cd` at the start of an earlier segment, then its `-C` options); a subshell's
 * `cd` ends with the subshell.
 */
function gitInvocations(tokens) {
  const found = [];
  const saved = [];
  let cd = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    const segStart = i === 0 || SEPARATORS.has(tokens[i - 1]);
    if (t === '(') saved.push(cd);
    else if (t === ')') cd = saved.pop() ?? [];
    else if (segStart && t === 'cd') {
      const dir = tokens[i + 1];
      cd = dir === undefined || endsArgv(dir) ? ['~'] : [...cd, dir];
    }
    if (!isProgram(t, 'git')) {
      i += 1;
      continue;
    }
    const { j, config } = skipGlobalOptions(tokens, i + 1);
    if (j >= tokens.length || endsArgv(tokens[j])) {
      i = j + 1;
      continue;
    }
    const args = [];
    let k = j + 1;
    while (k < tokens.length && !endsArgv(tokens[k])) args.push(tokens[k++]);
    found.push({ sub: tokens[j], args, config, dirs: [...cd, ...gitDirs(tokens, i + 1, j)] });
    i = k;
  }
  return found;
}

/** Commands git itself runs from its arguments: `rebase --exec`, `submodule foreach`, `bisect run`. */
function gitPayloads(sub, args) {
  if (sub === 'rebase') {
    const out = [];
    for (let j = 0; j < args.length; j++) {
      const a = args[j];
      if (a === '-x' || a === '--exec') out.push(args[j + 1] ?? '');
      else if (a.startsWith('--exec=')) out.push(a.slice('--exec='.length));
      else if (/^-x./.test(a)) out.push(a.slice(2));
    }
    return out;
  }
  const at = sub === 'submodule' ? args.indexOf('foreach') : sub === 'bisect' && args[0] === 'run' ? 0 : -1;
  if (at < 0) return [];
  const rest = args.slice(at + 1);
  while (rest[0] && rest[0].startsWith('-')) rest.shift();
  return rest.length ? [rest.join(' ')] : [];
}

function shortFlagHas(args, letter) {
  return args.some((a) => a.startsWith('-') && !a.startsWith('--') && a.slice(1).includes(letter));
}

// A + refspec forces the update (`+main`, `HEAD:+main`); --force-with-lease and -f/--force given together
// leave the bare force in charge.
function classifyPush(args) {
  const forcedRefspec = args.some((a) => !a.startsWith('-') && /(^|:)\+[^+]/.test(a));
  const bareForce = shortFlagHas(args, 'f') || hasLong(args, '--force') || forcedRefspec;
  if (bareForce) return 'force push rewrites remote history';
  return hasLong(args, '--mirror') ? 'git push --mirror overwrites and deletes remote refs' : null;
}

function classifyBranch(args) {
  const del = hasLong(args, '--delete') || shortFlagHas(args, 'd');
  const force = hasLong(args, '--force') || shortFlagHas(args, 'f');
  return shortFlagHas(args, 'D') || (del && force) ? 'git branch -D deletes an unmerged branch' : null;
}

const PROTECTED_BRANCHES = new Set(['main', 'master']);
const PUSH_VALUE_FLAGS = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
// Config keys that decide what a push sends, or define a command.
const PUSH_CONFIG = /^remote\..+\.(push|mirror)$/;
const ALIAS_CONFIG = /^alias\./;
// Config that loads another config file, which can define aliases.
const INCLUDE_CONFIG = /^include(if\..*)?\.path$/;
// push.default values that can send a branch other than the current one to its upstream or namesake.
const WIDE_PUSH_DEFAULT = new Set(['matching', 'upstream', 'tracking']);
const configKey = (entry) => entry.split('=')[0].toLowerCase();

/** The refspecs of a push: the positional arguments after the remote. */
function pushRefspecs(args) {
  const positional = [];
  for (let j = 0; j < args.length; j++) {
    if (PUSH_VALUE_FLAGS.has(args[j])) j += 1;
    else if (!args[j].startsWith('-')) positional.push(args[j]);
  }
  return positional.slice(1);
}

/** The branch a refspec updates on the remote, as git resolves it (`HEAD` and `@` are `branch`). */
function pushTarget(refspec, branch) {
  const dst = refspec.replace(/^\+/, '').split(':').pop();
  const name = dst === 'HEAD' || dst === '@' ? branch : dst;
  return name.replace(/^refs\//, '').replace(/^heads\//, '');
}

/** Block reason for a push that reaches a protected branch, given the current branch. */
function protectedPush(args, branch) {
  const reason = 'direct push to a protected branch; use kickoff-branch + release-branch';
  if (hasLong(args, '--all') || hasLong(args, '--branches') || hasLong(args, '--mirror')) return reason;
  const refspecs = pushRefspecs(args);
  if (refspecs.length === 0) return PROTECTED_BRANCHES.has(branch) ? reason : null;
  const reaches = (r) => { const t = pushTarget(r, branch); return PROTECTED_BRANCHES.has(t) || t.includes('*'); };
  return refspecs.some(reaches) ? reason : null;
}

/** True for a `git config` call that only reads. */
function configReadOnly(args) {
  const reads = ['--get', '--get-all', '--get-regexp', '--get-urlmatch', '--list', '-l'];
  return args.some((a) => reads.includes(a)) || ['get', 'list'].includes(args[0]);
}

/** Block reason for config given on the command line: an alias, or a push refspec on a push. */
function configReason(sub, config) {
  if (config.some((e) => ALIAS_CONFIG.test(configKey(e)) || INCLUDE_CONFIG.test(configKey(e)))) {
    return 'git -c alias.* or include.path defines a command the guard cannot read';
  }
  if (sub !== 'push') return null;
  const widePush = (e) => configKey(e) === 'push.default' && WIDE_PUSH_DEFAULT.has(e.slice(e.indexOf('=') + 1).toLowerCase());
  return config.some((e) => PUSH_CONFIG.test(configKey(e)) || widePush(e)) ? 'git -c remote.*.push or push.default decides what the push sends' : null;
}

/** True for a `git config` write that defines a command or decides what a push sends. */
function riskyConfigWrite(args) {
  if (configReadOnly(args)) return false;
  const lower = args.map((a) => a.toLowerCase());
  if (lower.some((a) => ALIAS_CONFIG.test(a) || PUSH_CONFIG.test(a) || INCLUDE_CONFIG.test(a))) return true;
  return lower.includes('push.default') && lower.some((a) => WIDE_PUSH_DEFAULT.has(a));
}

/** Block reason for an environment assignment that configures git (`GIT_CONFIG_KEY_0=alias.x`). */
function envConfigReason(tokens) {
  const configures = (t) => /^GIT_CONFIG_(PARAMETERS|COUNT|KEY_\d+|VALUE_\d+)=/.test(t)
    || (/^GIT_CONFIG(_GLOBAL|_SYSTEM)?=/.test(t) && t.slice(t.indexOf('=') + 1) !== '/dev/null');
  return tokens.some(configures) ? 'git configuration from the environment can define aliases the guard cannot read' : null;
}

// Pathspecs that name the whole working tree.
const WHOLE_TREE = new Set(['.', './', ':/', ':/.', ':/*', '*', ':(top)']);

/** Block reason for git restore: work is lost unless only the index is restored. */
function classifyRestore(args) {
  const worktree = hasLong(args, '--worktree') || shortFlagHas(args, 'W');
  const stagedOnly = (hasLong(args, '--staged') || shortFlagHas(args, 'S')) && !worktree;
  return worktree || (!stagedOnly && args.some((a) => WHOLE_TREE.has(a))) ? 'git restore discards local changes' : null;
}

/** Block reason for one normalized git invocation, or null to allow. */
function classifyGit(sub, args) {
  const wholeTree = args.some((a) => WHOLE_TREE.has(a));
  switch (sub) {
    case 'reset':
      return hasLong(args, '--hard') ? 'git reset --hard discards uncommitted work' : null;
    case 'clean':
      return shortFlagHas(args, 'f') || hasLong(args, '--force') ? 'git clean -f deletes untracked files' : null;
    case 'branch':
      return classifyBranch(args);
    case 'checkout':
      if (shortFlagHas(args, 'f') || hasLong(args, '--force')) return 'git checkout -f discards local changes';
      return wholeTree ? 'git checkout . discards local changes' : null;
    case 'restore':
      return classifyRestore(args);
    case 'switch':
      return shortFlagHas(args, 'f') || hasLong(args, '--force') || hasLong(args, '--discard-changes')
        ? 'git switch -f discards local changes' : null;
    case 'config':
      return riskyConfigWrite(args) ? 'git config alias.*, include.path, remote.*.push or push.default changes what a git command runs' : null;
    case 'push':
      return classifyPush(args);
    default:
      return null;
  }
}

/** Block reason for a push to, or a commit on, a protected branch (outside land mode). */
function protectedReason(sub, args, branch) {
  if (sub === 'push') return protectedPush(args, branch);
  return sub === 'commit' && PROTECTED_BRANCHES.has(branch) ? `direct commit to the protected branch ${branch}; use a feature branch` : null;
}

const GH_VALUE_FLAGS = new Set(['-R', '--repo', '--hostname']);
const MERGE_ENDPOINT = /(^|\/)(pulls\/[^/\s]+\/merge|repos\/[^/\s]+\/[^/\s]+\/merges)$/;
const GRAPHQL_MERGE = /\b(mergePullRequest|mergeBranch|enablePullRequestAutoMerge|enqueuePullRequest)\b/;
const MERGE_HINT = 'run: bash scripts/merge-pr.sh <pr-number>';

/** An API path as the server reads it: decoded, lower case, no query or fragment, no empty or dot segments. */
function apiPath(arg) {
  let path = arg;
  try { path = decodeURIComponent(arg); } catch { /* not percent-encoded: keep it */ }
  const segments = [];
  for (const seg of path.split(/[?#]/)[0].toLowerCase().split('/')) {
    if (seg === '..') segments.pop();
    else if (seg !== '.' && seg !== '') segments.push(seg);
  }
  return segments.join('/');
}

/** The argument list of every `gh` invocation. */
function ghInvocations(tokens) {
  const found = [];
  let i = 0;
  while (i < tokens.length) {
    if (!isProgram(tokens[i], 'gh')) {
      i += 1;
      continue;
    }
    const args = [];
    let k = i + 1;
    while (k < tokens.length && !endsArgv(tokens[k])) args.push(tokens[k++]);
    found.push(args);
    i = k;
  }
  return found;
}

/** The first two positional arguments of a gh command line, skipping flags and their values. */
function ghPositionals(args) {
  const positional = [];
  for (let j = 0; j < args.length && positional.length < 2; j++) {
    const a = args[j];
    if (!a.startsWith('-')) positional.push(a);
    else if (GH_VALUE_FLAGS.has(a)) j += 1;
  }
  return positional;
}

// Flags of `gh pr merge` that take a value: the value is data, not a flag (`--body --help`).
const GH_MERGE_VALUE_FLAGS = new Set(['-A', '--author-email', '-b', '--body', '-F', '--body-file',
  '-t', '--subject', '--match-head-commit', '-R', '--repo']);

// A group of short flags whose last letter takes a value reads the next word as that value (`-sb --help`).
const takesValue = (a) => GH_MERGE_VALUE_FLAGS.has(a) || /^-[A-Za-z]*[AbFtR]$/.test(a);

/** The arguments in flag or positional position, with the values of value-taking flags removed. */
function withoutFlagValues(args) {
  const out = [];
  for (let j = 0; j < args.length; j++) {
    if (takesValue(args[j])) j += 1; else out.push(args[j]);
  }
  return out;
}

/** Block reason for one gh invocation, or null to allow. */
function classifyGh(args) {
  const [group, action] = ghPositionals(args);
  if (group === 'pr' && action === 'merge') {
    const flags = withoutFlagValues(args);
    if (flags.includes('--help') || flags.includes('--disable-auto')) return null;
    return `gh pr merge skips the risk tier and the CI lock; ${MERGE_HINT}`;
  }
  if (group === 'api' && args.some((a) => MERGE_ENDPOINT.test(apiPath(a)) || GRAPHQL_MERGE.test(a))) {
    return `merging through the GitHub API skips the risk tier and the CI lock; ${MERGE_HINT}`;
  }
  return null;
}

/**
 * The verdict for a whole shell command: a reason to block, or null. `land` allows the protected
 * rules; `branch` is the current branch they judge.
 */
function classify(command, { land = false, branch = '', branchOf = () => undefined } = {}, depth = MAX_PAYLOAD_DEPTH) {
  const tokens = expandPayloads(tokenize(command));
  if (tokens.includes(TOO_DEEP) || depth === 0) return 'shell payloads nested too deep to read';
  if (tokens.includes(UNSURE)) return 'quotes that shells read differently; write the command without nested quotes';
  const envReason = envConfigReason(tokens);
  if (envReason) return envReason;
  for (const { sub, args, config, dirs } of gitInvocations(tokens)) {
    const at = dirs.length ? branchOf(dirs) ?? branch : branch;
    const reason = configReason(sub, config) || classifyGit(sub, args)
      || (land ? null : protectedReason(sub, args, at));
    if (reason) return reason;
    for (const payload of gitPayloads(sub, args)) {
      const inner = classify(payload, { land, branch, branchOf }, depth - 1);
      if (inner) return inner;
    }
  }
  const gh = ghInvocations(tokens);
  for (const args of gh) {
    const reason = classifyGh(args);
    if (reason) return reason;
  }
  // A GraphQL document can reach gh api on standard input (`-F query=@-`, a heredoc, a pipe).
  if (gh.some((args) => ghPositionals(args)[0] === 'api') && GRAPHQL_MERGE.test(command)) {
    return `merging through the GitHub API skips the risk tier and the CI lock; ${MERGE_HINT}`;
  }
  return null;
}

module.exports = { tokenize, expandPayloads, gitInvocations, classifyGit, ghInvocations, classifyGh, classify, branchResolver };

/**
 * A branchOf() for classify(): the branch checked out in the directory a list of `cd`/`-C` steps
 * reaches from `cwd`, or undefined when a step is built at run time or the directory is no repository.
 */
function branchResolver(cwd) {
  const path = require('path');
  const { execFileSync } = require('child_process');
  const home = process.env.HOME || cwd;
  return (dirs) => {
    if (dirs.some((d) => /[$`*?[]/.test(d))) return undefined;
    const dir = dirs.reduce((acc, d) => path.resolve(acc, d.replace(/^~(?=$|\/)/, home)), cwd);
    try {
      return execFileSync('git', ['-C', dir, 'rev-parse', '--abbrev-ref', 'HEAD'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }).trim();
    } catch {
      return undefined;
    }
  };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const fromStdin = argv.length === 1 && argv[0] === '--stdin';
  if (!fromStdin && (argv.length !== 2 || argv[0] !== '--command')) {
    process.stderr.write('usage: git-argv.js --command "<shell command>" | --stdin\n');
    process.exit(2);
  }
  // --stdin reads the command from standard input: no argument size limit applies to it.
  const command = fromStdin ? require('fs').readFileSync(0, 'utf8') : argv[1];
  const reason = classify(command, {
    land: process.env.GIT_BIGPOWERS_LAND === '1',
    branch: process.env.GIT_GUARD_BRANCH || '',
    branchOf: branchResolver(process.env.GIT_GUARD_CWD || process.cwd()),
  });
  process.stdout.write(reason ? `block: ${reason}\n` : 'allow\n');
  process.exit(reason ? 10 : 0);
}
