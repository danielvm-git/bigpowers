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
 * The command is split at operators glued to words (`a;b`, `$(x)`, a newline); comments are dropped and
 * heredoc bodies are read on their own; the payloads of shells, `eval`, `env -S`, command runners
 * (`watch`, `ssh`, `su`, ...), here-strings, pipes and redirects into a shell are expanded, so where a
 * command sits does not matter (BUG-2026-12-20-guard-argv-bypass-separators).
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
const multiWord = (t) => /\s/.test(t);

/** The operator starting at `i`: `&&` and `||` are two characters, everything else one. */
function readOperator(command, i) {
  const pair = command.slice(i, i + 2);
  return pair === '&&' || pair === '||' ? pair : command[i];
}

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

/** Index of the backtick that closes one opened before `from` (or the command length). */
function closingBacktick(command, from) {
  for (let j = from; j < command.length; j++) {
    if (command[j] === '\\') j += 1;
    else if (command[j] === '`') return j;
  }
  return command.length;
}

/** Index of the parenthesis that closes a `$(` opened before `from` (or the command length). */
function closingParen(command, from) {
  let depth = 1;
  for (let j = from; j < command.length; j++) {
    const c = command[j];
    if (c === '\\') j += 1;
    else if (c === "'") { const k = command.indexOf("'", j + 1); j = k < 0 ? command.length : k; }
    else if (c === '(') depth += 1;
    else if (c === ')' && --depth === 0) return j;
  }
  return command.length;
}

/** Inside a quote. Returns the index of the last character consumed. */
function consumeQuoted(st, command, i) {
  const ch = command[i];
  const next = command[i + 1];
  if (ch === st.quote || (st.quote === "$'" && ch === "'")) { st.quote = null; return i; }
  // Inside double quotes, $(...) and `...` still run: their text is read as commands too.
  if (st.quote === '"' && (ch === '`' || (ch === '$' && next === '('))) {
    const from = ch === '`' ? i + 1 : i + 2;
    const end = ch === '`' ? closingBacktick(command, from) : closingParen(command, from);
    st.bodies.push(command.slice(from, end));
    st.word += command.slice(i, end + 1);
    return end;
  }
  if (ch !== '\\' || st.quote === "'") { st.word += ch; return i; }
  if (st.quote === "$'") { const [text, last] = ansiEscape(command, i); st.word += text; return last; }
  if (next !== undefined && '"\\$`'.includes(next)) { st.word += next; return i + 1; }
  if (next === '\n') return i + 1;
  st.word += ch;
  return i;
}

/** `<<WORD`, `<<-WORD`, `<<'WORD'` at `i`: records the delimiter and returns the last index used. */
function readHeredocStart(st, command, i) {
  let j = i + 2;
  const strip = command[j] === '-';
  if (strip) j += 1;
  while (command[j] === ' ' || command[j] === '\t') j += 1;
  let delim = '';
  while (j < command.length && !/[\s;&|()<>]/.test(command[j])) {
    const c = command[j];
    if (c === '"' || c === "'") {
      // A quoted part of the delimiter may hold spaces and operators (`<<'E O F'`).
      const close = command.indexOf(c, j + 1);
      const stop = close < 0 ? command.length : close;
      delim += command.slice(j + 1, stop);
      j = stop + 1;
    } else if (c === '\\') {
      delim += command[j + 1] ?? '';
      j += 2;
    } else {
      delim += c;
      j += 1;
    }
  }
  st.flush();
  st.tokens.push('<<');
  if (delim) st.heredocs.push({ delim, strip });
  return j - 1;
}

/** After the newline at `i`, the bodies of pending heredocs: kept apart, returns the last index used. */
function readHeredocBodies(st, command, i) {
  let pos = i + 1;
  for (const { delim, strip } of st.heredocs) {
    const lines = [];
    while (pos < command.length) {
      const end = command.indexOf('\n', pos);
      const line = command.slice(pos, end < 0 ? command.length : end);
      pos = end < 0 ? command.length : end + 1;
      if ((strip ? line.replace(/^\t+/, '') : line) === delim) break;
      lines.push(line);
    }
    st.bodies.push(lines.join('\n'));
  }
  st.heredocs = [];
  return pos - 1;
}

/** Consume the character at `i`; returns the index of the last character consumed. */
function consume(st, command, i) {
  const ch = command[i];
  if (st.quote) return consumeQuoted(st, command, i);
  if (ch === '\\') {
    if (command[i + 1] !== undefined && command[i + 1] !== '\n') st.word = (st.word ?? '') + command[i + 1];
    return command[i + 1] === undefined ? i : i + 1;
  }
  // A comment runs to the end of the line; a quote inside it opens nothing.
  if (ch === '#' && st.word === null) {
    const nl = command.indexOf('\n', i);
    return nl < 0 ? command.length - 1 : nl - 1;
  }
  if (ch === '$' && command[i + 1] === "'") { st.quote = "$'"; st.word = st.word ?? ''; return i + 1; }
  // $"..." is a locale string: bash reads it as a double-quoted string.
  if (ch === '$' && command[i + 1] === '"') { st.quote = '"'; st.word = st.word ?? ''; return i + 1; }
  // A here-string operator is a token of its own, also when glued (`bash<<<'...'`).
  if (command.startsWith('<<<', i)) { st.flush(); st.tokens.push('<<<'); return i + 2; }
  if (command.startsWith('<<', i)) return readHeredocStart(st, command, i);
  if (ch === '"' || ch === "'") { st.quote = ch; st.word = st.word ?? ''; return i; }
  if (ch === '\n' || OPERATOR_CHARS.has(ch)) {
    st.flush();
    const op = readOperator(command, i);
    st.tokens.push(op);
    return ch === '\n' && st.heredocs.length ? readHeredocBodies(st, command, i) : i + op.length - 1;
  }
  if (/\s/.test(ch)) st.flush(); else st.word = (st.word ?? '') + ch;
  return i;
}

/**
 * Quote-aware split. Unquoted operators and newlines are tokens of their own even when glued to a
 * word, so `git status;git push -f` is two commands. A heredoc body is tokenized on its own after the
 * command, so its quotes cannot hide later lines. Bad quoting degrades to whitespace splitting, never
 * to eval.
 */
function tokenize(command) {
  const st = {
    tokens: [], word: null, quote: null, heredocs: [], bodies: [], // word === null: no word in progress
    flush() { if (this.word !== null) this.tokens.push(...braceWords(this.word).map(asData)); this.word = null; },
  };
  for (let i = 0; i < command.length; i++) i = consume(st, command, i);
  st.flush();
  const tokens = st.tokens;
  for (const body of st.bodies) tokens.push('\n', ...tokenize(body));
  return tokens;
}

// A word can only spell an operator through quotes or escapes (`';'`, `\|`): it is data, so it is
// marked and never splits a command. Real operators are pushed by consume() and are never marked.
const DATA_MARK = '\u0001';
const asData = (word) => (SEPARATORS.has(word) || word === '<<' || word === '<<<' ? DATA_MARK + word : word);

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
  const base = baseName(token);
  return base === name || (/[*?[]/.test(base) && globMatches(base, name));
}

/** True when `arg` is the long option `full` or a prefix git accepts for it (`--har` for `--hard`). */
function longOpt(arg, full) {
  const name = arg.split('=')[0];
  return name === full || (name.startsWith('--') && name.length >= 4 && full.startsWith(name));
}
const hasLong = (args, full) => args.some((a) => longOpt(a, full));

/** Start and end (exclusive) of the command segment of every token, in one pass. */
function segments(tokens) {
  const starts = new Array(tokens.length);
  const ends = new Array(tokens.length);
  let start = 0;
  for (let i = 0; i <= tokens.length; i++) {
    if (i < tokens.length && !SEPARATORS.has(tokens[i])) { starts[i] = start; continue; }
    for (let k = start; k < i; k++) ends[k] = i;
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
  const here = rest.indexOf('<<<');
  if (here >= 0 && here + 1 < rest.length) return { payloads: [rest[here + 1]], stdin: false };
  // A shell reads its standard input when it is the program of its segment (or follows wrappers
  // such as sudo or timeout) and that segment reads a pipe, a redirect or a process substitution.
  const program = programIndex(tokens, start, end);
  const leads = i === program || WRAPPERS.has(baseName(tokens[program]));
  const redirected = rest.some((t) => /^<(?!<)/.test(t));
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
    if (found.stdin) payloads.push(...tokens.filter(multiWord));
  }
  for (const payload of new Set(payloads)) {
    if (!SEPARATORS.has(payload)) out.push('\n', ...expandPayloads(tokenize(payload), depth - 1));
  }
  return out;
}

/** The config entry a global option sets (`-c key=value`, `-ckey=value`, `--config-env=key=ENV`), or null. */
function configEntry(tokens, j) {
  const opt = tokens[j];
  if (opt === '-c' || opt === '--config-env') return SEPARATORS.has(tokens[j + 1]) ? '' : tokens[j + 1] ?? '';
  if (opt.startsWith('--config-env=')) return opt.slice('--config-env='.length);
  if (opt.startsWith('-c')) return opt.slice(2);
  return null;
}

/** The subcommand index after `git` and its global options, and the config entries they set. */
function skipGlobalOptions(tokens, j) {
  const config = [];
  while (j < tokens.length) {
    const opt = tokens[j];
    if (SEPARATORS.has(opt) || !opt.startsWith('-')) break;
    const entry = configEntry(tokens, j);
    if (entry !== null) config.push(entry);
    j += VALUE_FLAGS.has(opt) && j + 1 < tokens.length && !SEPARATORS.has(tokens[j + 1]) ? 2 : 1;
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
      cd = dir === undefined || SEPARATORS.has(dir) ? ['~'] : [...cd, dir];
    }
    if (!isProgram(t, 'git')) {
      i += 1;
      continue;
    }
    const { j, config } = skipGlobalOptions(tokens, i + 1);
    if (j >= tokens.length || SEPARATORS.has(tokens[j])) {
      i = j + 1;
      continue;
    }
    const args = [];
    let k = j + 1;
    while (k < tokens.length && !SEPARATORS.has(tokens[k])) args.push(tokens[k++]);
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
    while (k < tokens.length && !SEPARATORS.has(tokens[k])) args.push(tokens[k++]);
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
