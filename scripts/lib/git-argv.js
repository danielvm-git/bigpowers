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
const SEPARATORS = new Set([';', '&&', '||', '|', '&', '(', ')', '\n']);
const isShortFlag = (opt) => opt.startsWith('-') && !opt.startsWith('--') && opt.length > 1;

/** Quote-aware split; bad quoting degrades to whitespace splitting, never to eval. */
function tokenize(command) {
  const tokens = [];
  let current = '';
  let quote = null;
  let hasToken = false;
  for (const ch of command) {
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken) tokens.push(current);
      current = '';
      hasToken = false;
      continue;
    }
    current += ch;
    hasToken = true;
  }
  if (hasToken) tokens.push(current);
  return tokens;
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
    if (tokens[i].split('/').pop() !== 'git') {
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

/** The verdict for a whole shell command: a reason to block, or null. */
function classify(command) {
  for (const { sub, args } of gitInvocations(tokenize(command))) {
    const reason = classifyGit(sub, args);
    if (reason) return reason;
  }
  return null;
}

module.exports = { tokenize, gitInvocations, classifyGit, classify };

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
