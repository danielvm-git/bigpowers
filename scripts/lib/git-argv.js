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
 * Rule table (keep in sync with the TS port):
 *   reset     block when any argument is --hard
 *   clean     block when any short flag carries `f` (-f, -fd, -fdx) or --force
 *   branch    block on -D, or on --delete together with --force/-f
 *   checkout  block on -f/--force, or on a whole-tree pathspec (`.`, `./`, `:/`, `*`)
 *   restore   block on --worktree, or on a whole-tree pathspec
 *   switch    block on -f/--force/--discard-changes
 *   push      block on -f/--force/+refspec/--mirror (a lease does not excuse a bare force);
 *             outside land mode, block a refspec whose target is main or master
 *   config    block a write to an alias.* key; `git -c alias.*` is blocked too: an alias runs any command
 *   gh pr merge          block (except --help and --disable-auto in flag position): the PR merge goes through
 *                        scripts/merge-pr.sh, which checks the risk tier and the CI lock (e94s04)
 *   gh api <merge call>  block a pull request merge endpoint, the branch merges endpoint and the
 *                        GraphQL mutations mergePullRequest, mergeBranch, enablePullRequestAutoMerge,
 *                        enqueuePullRequest; the path is decoded and normalized first
 *
 * The command is split at operators glued to words (`a;b`, `$(x)`, a newline) and `bash -c` / `eval`
 * payloads are expanded, so where a command sits does not matter
 * (BUG-2026-12-20-guard-argv-bypass-separators).
 *
 * CLI:  node git-argv.js --command "<shell command>"  → `block: <reason>` or `allow`
 *       GIT_BIGPOWERS_LAND=1 in the environment allows a push to main (scripts/land-branch.sh)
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
// Programs that run a command string given with -c, from a here-string or from a pipe.
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash', 'mksh', 'yash', 'posh', 'fish',
  'csh', 'tcsh', 'script']);
// `. file` and `source file` run a here-string or a pipe when the file is standard input.
const STDIN_SOURCES = new Set(['.', 'source']);
const MAX_PAYLOAD_DEPTH = 3;
// Marks a payload left unread at the depth limit: the command is blocked, not allowed.
const TOO_DEEP = '\u0000too-deep';

/** The operator starting at `i`: `&&` and `||` are two characters, everything else one. */
function readOperator(command, i) {
  const pair = command.slice(i, i + 2);
  return pair === '&&' || pair === '||' ? pair : command[i];
}

const ANSI_ESCAPES = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', e: '\x1b', f: '\f', v: '\v' };

/** One backslash escape inside $'...' starting after the backslash at `i`: [text, last index used]. */
function ansiEscape(command, i) {
  const c = command[i + 1];
  if (c in ANSI_ESCAPES) return [ANSI_ESCAPES[c], i + 1];
  const hex = c === 'x' && /^[0-9a-fA-F]{1,2}/.exec(command.slice(i + 2, i + 4));
  if (hex) return [String.fromCharCode(parseInt(hex[0], 16)), i + 1 + hex[0].length];
  const oct = /^[0-7]{1,3}/.exec(command.slice(i + 1, i + 4));
  if (oct) return [String.fromCharCode(parseInt(oct[0], 8)), i + oct[0].length];
  return c === undefined ? ['', i] : [c, i + 1];
}

/** Inside a quote. Returns the index of the last character consumed. */
function consumeQuoted(st, command, i) {
  const ch = command[i];
  const next = command[i + 1];
  if (ch === st.quote || (st.quote === "$'" && ch === "'")) { st.quote = null; return i; }
  if (ch !== '\\' || st.quote === "'") { st.word += ch; return i; }
  if (st.quote === "$'") { const [text, last] = ansiEscape(command, i); st.word += text; return last; }
  if (next !== undefined && '"\\$`'.includes(next)) { st.word += next; return i + 1; }
  if (next === '\n') return i + 1;
  st.word += ch;
  return i;
}

/** Consume the character at `i`; returns the index of the last character consumed. */
function consume(st, command, i) {
  const ch = command[i];
  if (st.quote) return consumeQuoted(st, command, i);
  if (ch === '\\') {
    if (command[i + 1] !== undefined && command[i + 1] !== '\n') st.word = (st.word ?? '') + command[i + 1];
    return command[i + 1] === undefined ? i : i + 1;
  }
  if (ch === '$' && command[i + 1] === "'") { st.quote = "$'"; st.word = st.word ?? ''; return i + 1; }
  // $"..." is a locale string: bash reads it as a double-quoted string.
  if (ch === '$' && command[i + 1] === '"') { st.quote = '"'; st.word = st.word ?? ''; return i + 1; }
  // A here-string operator is a token of its own, also when glued (`bash<<<'...'`).
  if (command.startsWith('<<<', i)) { st.flush(); st.tokens.push('<<<'); return i + 2; }
  if (ch === '"' || ch === "'") { st.quote = ch; st.word = st.word ?? ''; return i; }
  if (ch === '\n' || OPERATOR_CHARS.has(ch)) {
    st.flush();
    const op = readOperator(command, i);
    st.tokens.push(op);
    return i + op.length - 1;
  }
  if (/\s/.test(ch)) st.flush(); else st.word = (st.word ?? '') + ch;
  return i;
}

/**
 * Quote-aware split. Unquoted operators and newlines are tokens of their own even when glued to a
 * word, so `git status;git push -f` is two commands. Bad quoting degrades to whitespace splitting,
 * never to eval.
 */
function tokenize(command) {
  const st = {
    tokens: [], word: null, quote: null, // word === null: no word in progress
    flush() { if (this.word !== null) this.tokens.push(this.word); this.word = null; },
  };
  for (let i = 0; i < command.length; i++) i = consume(st, command, i);
  st.flush();
  return st.tokens.flatMap(braceWords);
}

/** One level of brace expansion of a word without spaces: `{gh,pr,merge}` is three words. */
function braceWords(token) {
  const m = /^([^{}\s]*)\{([^{}\s]*,[^{}\s]*)\}([^{}\s]*)$/.exec(token);
  return m ? m[2].split(',').map((part) => m[1] + part + m[3]) : [token];
}

const baseName = (token) => token.split('/').pop();

/** Index of the `-c` payload of a shell invocation starting at `i`, skipping `--`; -1 if none. */
function shellPayloadIndex(tokens, i) {
  for (let j = i + 1; j < tokens.length && !SEPARATORS.has(tokens[j]); j++) {
    if (!/^-[A-Za-z]*c[A-Za-z]*$/.test(tokens[j])) continue;
    let k = j + 1;
    while (tokens[k] === '--') k += 1;
    return k < tokens.length ? k : -1;
  }
  return -1;
}

/** The text after a `<<<` in the command starting at `i`, or undefined. */
function hereString(tokens, i) {
  for (let j = i + 1; j < tokens.length && !SEPARATORS.has(tokens[j]); j++) {
    if (tokens[j] === '<<<') return tokens[j + 1];
  }
  return undefined;
}

/** The string `env -S` / `env --split-string` splits into a command, or undefined. */
function envSplitString(tokens, i) {
  for (let j = i + 1; j < tokens.length && !SEPARATORS.has(tokens[j]); j++) {
    const t = tokens[j];
    if (t === '-S' || t === '--split-string') return tokens[j + 1];
    if (t.startsWith('--split-string=')) return t.slice('--split-string='.length);
    if (/^-S./.test(t)) return t.slice(2);
  }
  return undefined;
}

/** The payload of `bash -c`, `eval`, `env -S` or a here-string, or null; `piped` is true for `... | bash`. */
function payloadOf(tokens, i) {
  const name = baseName(tokens[i]);
  if (name === 'eval') return { payload: tokens[i + 1] };
  if (name === 'env') {
    const split = envSplitString(tokens, i);
    return split === undefined ? null : { payload: split };
  }
  const source = STDIN_SOURCES.has(tokens[i]);
  if (!SHELLS.has(name) && !source) return null;
  const at = source ? -1 : shellPayloadIndex(tokens, i);
  if (at >= 0) return { payload: tokens[at] };
  const here = hereString(tokens, i);
  if (here !== undefined) return { payload: here };
  return { piped: tokens[i - 1] === '|' && (!source || tokens[i + 1] === '/dev/stdin') };
}

/** True when some token starts a payload that was not read. */
function hasPayload(tokens) {
  return tokens.some((_, i) => {
    const found = payloadOf(tokens, i);
    return Boolean(found && (found.payload !== undefined || found.piped));
  });
}

/** Tokens of the payloads of `bash -c "..."`, `eval "..."`, `bash <<< "..."` and `"..." | bash`, as further commands. */
function expandPayloads(tokens, depth = MAX_PAYLOAD_DEPTH) {
  if (depth === 0) return hasPayload(tokens) ? [...tokens, '\n', TOO_DEEP] : tokens;
  const out = tokens.slice();
  const payloads = [];
  for (let i = 0; i < tokens.length; i++) {
    const found = payloadOf(tokens, i);
    if (!found) continue;
    if (found.payload !== undefined) payloads.push(found.payload);
    // A shell reading its commands from a pipe: every multi-word token before it may be a command.
    if (found.piped) payloads.push(...tokens.slice(0, i).filter((t) => /\s/.test(t)));
  }
  for (const payload of new Set(payloads)) {
    if (!SEPARATORS.has(payload)) out.push('\n', ...expandPayloads(tokenize(payload), depth - 1));
  }
  return out;
}

/** The config entry a global option sets (`-c key=value`, `-ckey=value`, `--config-env=key=ENV`), or null. */
function configEntry(tokens, j) {
  const opt = tokens[j];
  if (opt === '-c' || opt === '--config-env') return tokens[j + 1] ?? '';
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
    j += VALUE_FLAGS.has(opt) ? 2 : 1;
  }
  return { j, config };
}

/** Every { sub, args, config } git invocation in the token stream. */
function gitInvocations(tokens) {
  const found = [];
  let i = 0;
  while (i < tokens.length) {
    if (baseName(tokens[i]) !== 'git') {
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
    found.push({ sub: tokens[j], args, config });
    i = k;
  }
  return found;
}

function shortFlagHas(args, letter) {
  return args.some((a) => a.startsWith('-') && !a.startsWith('--') && a.slice(1).includes(letter));
}

// A + refspec forces the update (`+main`, `HEAD:+main`); --force-with-lease and -f/--force given together
// leave the bare force in charge.
function classifyPush(args) {
  const forcedRefspec = args.some((a) => !a.startsWith('-') && /(^|:)\+[^+]/.test(a));
  const bareForce = shortFlagHas(args, 'f') || args.includes('--force') || forcedRefspec;
  if (bareForce) return 'force push rewrites remote history';
  return args.includes('--mirror') ? 'git push --mirror overwrites and deletes remote refs' : null;
}

const PROTECTED_BRANCHES = new Set(['main', 'master']);
const PUSH_VALUE_FLAGS = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);

/** The refspecs of a push: the positional arguments after the remote. */
function pushRefspecs(args) {
  const positional = [];
  for (let j = 0; j < args.length; j++) {
    if (PUSH_VALUE_FLAGS.has(args[j])) j += 1;
    else if (!args[j].startsWith('-')) positional.push(args[j]);
  }
  return positional.slice(1);
}

/** Block reason for a push whose target is a protected branch (`main`, `HEAD:refs/heads/main`, `--delete main`). */
function protectedPush(args) {
  const target = (refspec) => refspec.replace(/^\+/, '').split(':').pop().replace(/^refs\/heads\//, '');
  return pushRefspecs(args).some((r) => PROTECTED_BRANCHES.has(target(r)))
    ? 'direct push to a protected branch; use kickoff-branch + release-branch' : null;
}

/** True for a `git config` call that only reads. */
function configReadOnly(args) {
  const reads = ['--get', '--get-all', '--get-regexp', '--get-urlmatch', '--list', '-l'];
  return args.some((a) => reads.includes(a)) || ['get', 'list'].includes(args[0]);
}

/** Block reason for an alias defined on the command line: it can run any command. */
function aliasReason(config) {
  return config.some((entry) => entry.toLowerCase().startsWith('alias.'))
    ? 'git -c alias.* defines a command the guard cannot read' : null;
}

function classifyBranch(args) {
  const del = args.includes('--delete') || shortFlagHas(args, 'd');
  const force = args.includes('--force') || shortFlagHas(args, 'f');
  return shortFlagHas(args, 'D') || (del && force) ? 'git branch -D deletes an unmerged branch' : null;
}

// Pathspecs that name the whole working tree.
const WHOLE_TREE = new Set(['.', './', ':/', ':/.', ':/*', '*', ':(top)']);

/** Block reason for one normalized git invocation, or null to allow. */
function classifyGit(sub, args) {
  const has = (a) => args.includes(a);
  const wholeTree = args.some((a) => WHOLE_TREE.has(a));
  switch (sub) {
    case 'reset':
      return has('--hard') ? 'git reset --hard discards uncommitted work' : null;
    case 'clean':
      return shortFlagHas(args, 'f') || has('--force') ? 'git clean -f deletes untracked files' : null;
    case 'branch':
      return classifyBranch(args);
    case 'checkout':
      if (shortFlagHas(args, 'f') || has('--force')) return 'git checkout -f discards local changes';
      return wholeTree ? 'git checkout . discards local changes' : null;
    case 'restore':
      return has('--worktree') || shortFlagHas(args, 'W') || wholeTree ? 'git restore discards local changes' : null;
    case 'switch':
      return shortFlagHas(args, 'f') || has('--force') || has('--discard-changes')
        ? 'git switch -f discards local changes' : null;
    case 'config':
      return args.some((a) => a.toLowerCase().startsWith('alias.')) && !configReadOnly(args)
        ? 'git config alias.* defines a command the guard cannot read' : null;
    case 'push':
      return classifyPush(args);
    default:
      return null;
  }
}

const GH_VALUE_FLAGS = new Set(['-R', '--repo', '--hostname']);
const MERGE_ENDPOINT = /(^|\/)(pulls\/[^/\s]+\/merge|repos\/[^/\s]+\/[^/\s]+\/merges)$/;
const GRAPHQL_MERGE = /\b(mergePullRequest|mergeBranch|enablePullRequestAutoMerge|enqueuePullRequest)\b/;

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
const MERGE_HINT = 'run: bash scripts/merge-pr.sh <pr-number>';

/** The argument list of every `gh` invocation. */
function ghInvocations(tokens) {
  const found = [];
  let i = 0;
  while (i < tokens.length) {
    if (baseName(tokens[i]) !== 'gh') {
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
    else if (GH_VALUE_FLAGS.has(a) ) j += 1;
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

/** The verdict for a whole shell command: a reason to block, or null. `land` allows a push to main. */
function classify(command, { land = false } = {}) {
  const tokens = expandPayloads(tokenize(command));
  if (tokens.includes(TOO_DEEP)) return 'shell payloads nested too deep to read';
  for (const { sub, args, config } of gitInvocations(tokens)) {
    const reason = aliasReason(config) || classifyGit(sub, args)
      || (sub === 'push' && !land ? protectedPush(args) : null);
    if (reason) return reason;
  }
  for (const args of ghInvocations(tokens)) {
    const reason = classifyGh(args);
    if (reason) return reason;
  }
  return null;
}

module.exports = { tokenize, expandPayloads, gitInvocations, classifyGit, ghInvocations, classifyGh, classify };

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.length !== 2 || argv[0] !== '--command') {
    process.stderr.write('usage: git-argv.js --command "<shell command>"\n');
    process.exit(2);
  }
  const reason = classify(argv[1], { land: process.env.GIT_BIGPOWERS_LAND === '1' });
  process.stdout.write(reason ? `block: ${reason}\n` : 'allow\n');
  process.exit(reason ? 10 : 0);
}
