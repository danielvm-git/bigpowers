#!/usr/bin/env node
// story: BUG-2026-11-03-guard-git-flag-normalize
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
 *   checkout  block on -f/--force, or on a `.` pathspec (with or without --)
 *   restore   block on --worktree, or on a `.` pathspec
 *   push      block on -f/--force/+refspec, unless --force-with-lease is given
 *   gh pr merge          block (except --help and --disable-auto): the PR merge goes through
 *                        scripts/merge-pr.sh, which checks the risk tier and the CI lock (e94s04)
 *   gh api <merge call>  block a pull request merge endpoint, the branch merges endpoint and the
 *                        GraphQL mutations mergePullRequest, enablePullRequestAutoMerge, enqueuePullRequest
 *
 * The command is split at operators glued to words (`a;b`, `$(x)`, a newline) and `bash -c` / `eval`
 * payloads are expanded, so where a command sits does not matter
 * (BUG-2026-12-20-guard-argv-bypass-separators).
 *
 * CLI:  node git-argv.js --command "<shell command>"  → `block: <reason>` or `allow`
 * Exit: 0 allow, 10 block, 2 usage error.
 */

const VALUE_FLAGS = new Set([
  '-C', '-c', '--exec-path', '--git-dir', '--work-tree', '--namespace',
  '--super-prefix', '--config-env',
]);
const BARE_FLAGS = new Set([
  '-p', '--paginate', '--no-pager', '--bare', '--no-replace-objects',
  '--literal-pathspecs', '--glob-pathspecs', '--icase-pathspecs',
  '--no-optional-locks', '--version', '--help',
]);
const SEPARATORS = new Set([';', '&&', '||', '|', '&', '(', ')', '\n', '`']);
const OPERATOR_CHARS = new Set([';', '&', '|', '(', ')', '`']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash']);
const MAX_PAYLOAD_DEPTH = 3;
const isShortFlag = (opt) => opt.startsWith('-') && !opt.startsWith('--') && opt.length > 1;

/** The operator starting at `i`: `&&` and `||` are two characters, everything else one. */
function readOperator(command, i) {
  const pair = command.slice(i, i + 2);
  return pair === '&&' || pair === '||' ? pair : command[i];
}

/** Consume the character at `i`; returns the index of the last character consumed. */
function consume(st, command, i) {
  const ch = command[i];
  if (st.quote) {
    if (ch === st.quote) st.quote = null; else st.word += ch;
    return i;
  }
  if (ch === '"' || ch === "'") {
    st.quote = ch;
    st.word = st.word ?? '';
    return i;
  }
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
  return st.tokens;
}

const baseName = (token) => token.split('/').pop();

/** Tokens of the payloads of `bash -c "..."` and `eval "..."`, appended as further commands. */
function expandPayloads(tokens, depth = MAX_PAYLOAD_DEPTH) {
  if (depth === 0) return tokens;
  const out = tokens.slice();
  for (let i = 0; i < tokens.length; i++) {
    const name = baseName(tokens[i]);
    let payload = null;
    if (name === 'eval') payload = tokens[i + 1];
    else if (SHELLS.has(name)) {
      for (let j = i + 1; j < tokens.length && !SEPARATORS.has(tokens[j]); j++) {
        if (/^-[A-Za-z]*c[A-Za-z]*$/.test(tokens[j])) { payload = tokens[j + 1]; break; }
      }
    }
    if (payload && !SEPARATORS.has(payload)) out.push('\n', ...expandPayloads(tokenize(payload), depth - 1));
  }
  return out;
}

/** Index of the subcommand after `git` and its global options. */
function skipGlobalOptions(tokens, j) {
  while (j < tokens.length) {
    const opt = tokens[j];
    if (SEPARATORS.has(opt)) break;
    const name = opt.split('=')[0];
    if (VALUE_FLAGS.has(name)) {
      j += opt.includes('=') ? 1 : 2;
    } else if (BARE_FLAGS.has(name) || isShortFlag(opt)) {
      j += 1;
    } else {
      break;
    }
  }
  return j;
}

/** Every { sub, args } git invocation in the token stream. */
function gitInvocations(tokens) {
  const found = [];
  let i = 0;
  while (i < tokens.length) {
    if (baseName(tokens[i]) !== 'git') {
      i += 1;
      continue;
    }
    const j = skipGlobalOptions(tokens, i + 1);
    if (j >= tokens.length || SEPARATORS.has(tokens[j])) {
      i = j + 1;
      continue;
    }
    const args = [];
    let k = j + 1;
    while (k < tokens.length && !SEPARATORS.has(tokens[k])) args.push(tokens[k++]);
    found.push({ sub: tokens[j], args });
    i = k;
  }
  return found;
}

function shortFlagHas(args, letter) {
  return args.some((a) => a.startsWith('-') && !a.startsWith('--') && a.slice(1).includes(letter));
}

function classifyPush(args) {
  const leased = args.some((a) => a === '--force-with-lease' || a.startsWith('--force-with-lease='));
  const forced = args.includes('-f') || args.includes('--force')
    || args.some((a) => a.startsWith('+') && !a.startsWith('++'));
  return forced && !leased ? 'force push rewrites remote history' : null;
}

/** Block reason for one normalized git invocation, or null to allow. */
function classifyGit(sub, args) {
  const has = (a) => args.includes(a);
  switch (sub) {
    case 'reset':
      return has('--hard') ? 'git reset --hard discards uncommitted work' : null;
    case 'clean':
      return shortFlagHas(args, 'f') || has('--force') ? 'git clean -f deletes untracked files' : null;
    case 'branch':
      return has('-D') || (has('--delete') && (has('--force') || shortFlagHas(args, 'f')))
        ? 'git branch -D deletes an unmerged branch' : null;
    case 'checkout':
      if (has('-f') || has('--force')) return 'git checkout -f discards local changes';
      return has('.') ? 'git checkout . discards local changes' : null;
    case 'restore':
      return has('--worktree') || has('.') ? 'git restore discards local changes' : null;
    case 'push':
      return classifyPush(args);
    default:
      return null;
  }
}

const GH_VALUE_FLAGS = new Set(['-R', '--repo', '--hostname']);
const MERGE_ENDPOINT = /(^|\/)(pulls\/[^/\s]+\/merge|repos\/[^/\s]+\/[^/\s]+\/merges)\/?(\?.*)?$/;
const GRAPHQL_MERGE = /\b(mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest)\b/;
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

/** Block reason for one gh invocation, or null to allow. */
function classifyGh(args) {
  const [group, action] = ghPositionals(args);
  if (group === 'pr' && action === 'merge') {
    if (args.includes('--help') || args.includes('--disable-auto')) return null;
    return `gh pr merge skips the risk tier and the CI lock; ${MERGE_HINT}`;
  }
  if (group === 'api' && args.some((a) => MERGE_ENDPOINT.test(a) || GRAPHQL_MERGE.test(a))) {
    return `merging through the GitHub API skips the risk tier and the CI lock; ${MERGE_HINT}`;
  }
  return null;
}

/** The verdict for a whole shell command: a reason to block, or null. */
function classify(command) {
  const tokens = expandPayloads(tokenize(command));
  for (const { sub, args } of gitInvocations(tokens)) {
    const reason = classifyGit(sub, args);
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
  const reason = classify(argv[1]);
  process.stdout.write(reason ? `block: ${reason}\n` : 'allow\n');
  process.exit(reason ? 10 : 0);
}
