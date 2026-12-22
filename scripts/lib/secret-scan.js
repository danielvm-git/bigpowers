#!/usr/bin/env node
// story: e86s03
'use strict';
/*
 * Blocks a `git commit` that adds a secret.
 *
 * Reads the lines the commit adds, in the repository it runs in: the index, plus the working tree for
 * `commit -a`, `commit <path>` and a `git add` in the same command. Also reads the command itself,
 * which can write a file or carry the message. secret-patterns.js holds the formats.
 *
 * When the scan cannot run (unknown folder, git fails, too much text) the commit is blocked with the
 * cause. An unread commit is never reported as clean.
 *
 * CLI: secret-scan.js           the command on standard input, HOOK_CWD the session's folder; prints
 *                               `block: <reason>` or `allow` (for the hooks)
 *      secret-scan.js --staged  scans the index of the current repository; exit 1 when it holds a
 *                               secret, 2 when it cannot be read (for a git pre-commit hook)
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { tokenize, expandPayloads, gitInvocations } = require('./git-argv.js');
const { commandsOf, followCd, withoutHeredocText } = require('./shell-commands.js');
const { findSecrets, RULE_IDS } = require('./secret-patterns.js');

const ALLOWLIST = '.bigpowers/secret-allowlist';
const MAX_BYTES = 128 * 1024 * 1024;
const GIT_TIMEOUT_MS = 20000;
const MAX_REPORTED = 5;

/** The scan could not read what the commit adds. */
class ScanError extends Error {}

// --- git -----------------------------------------------------------------------------------------

/** Runs git in `dir` and returns its output, one character per byte. */
function git(dir, args) {
  const run = spawnSync('git', ['-C', dir, ...args], {
    encoding: 'latin1', maxBuffer: MAX_BYTES, timeout: GIT_TIMEOUT_MS,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' },
  });
  if (run.error && run.error.code === 'ENOBUFS') throw new ScanError('the commit adds too much text to read');
  if (run.error || run.status !== 0) {
    const cause = run.error ? run.error.code : run.stderr.trim().split('\n')[0];
    throw new ScanError(`git ${args.find((a) => /^[a-z]/.test(a) && !a.includes('.'))} failed (${cause})`);
  }
  return run.stdout;
}

// The user's diff settings and .gitattributes must not change, colour or hide the text.
const DIFF = ['-c', 'core.quotePath=false', '-c', 'diff.relative=false', 'diff', '--no-color', '--no-ext-diff', '--no-textconv',
  '--text', '--unified=0', '--src-prefix=a/', '--dst-prefix=b/', '--ignore-submodules'];

const utf8 = (latin1) => Buffer.from(latin1, 'latin1').toString('utf8');

/** The path in a `+++ b/<path>` header; git quotes a name that holds a quote or a control character. */
function headerPath(text) {
  const name = text.replace(/\t$/, '');
  if (!name.startsWith('"')) return utf8(name.slice(2));
  return utf8(name.slice(3, -1).replace(/\\(["\\])/g, '$1'));
}

/** The added lines of a diff, as runs of consecutive lines: [{ file, start, lines }]. */
function addedRuns(diff) {
  const runs = [];
  let file = '';
  let left = 0; // new-side lines still to come in this hunk: only outside a hunk is `+++` a header
  let removed = 0;
  let next = 0;
  for (const text of diff.split('\n')) {
    if (left === 0 && removed === 0) {
      const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text);
      if (hunk) {
        removed = Number(hunk[1] ?? 1);
        next = Number(hunk[2]);
        left = Number(hunk[3] ?? 1);
        if (left) runs.push({ file, start: next, lines: [] });
      } else if (text.startsWith('+++ ')) file = headerPath(text.slice(4));
    } else if (text.startsWith('+')) {
      // UTF-16 text has a zero byte beside each ASCII character.
      runs[runs.length - 1].lines.push(text.slice(1).replace(/\0/g, ''));
      left -= 1;
    } else if (text.startsWith('-')) removed -= 1;
  }
  return runs;
}

const diffRuns = (dir, args) => addedRuns(git(dir, [...DIFF, ...args]));

/** The untracked files `git add` would take below `paths`, as runs. */
function untrackedRuns({ dir, paths, forced }) {
  const listed = git(dir, ['ls-files', '-z', '--others', ...(forced ? [] : ['--exclude-standard']), '--', ...paths]);
  const runs = [];
  let bytes = 0;
  for (const name of listed.split('\0').filter(Boolean).map(utf8)) {
    const full = path.resolve(dir, name);
    const stat = fs.lstatSync(full);
    if (!stat.isFile()) continue;
    bytes += stat.size;
    if (bytes > MAX_BYTES) throw new ScanError('the commit adds too much text to read');
    runs.push({ file: name, start: 1, lines: fs.readFileSync(full, 'latin1').replace(/\0/g, '').split('\n') });
  }
  return runs;
}

// --- the command -----------------------------------------------------------------------------------

/** The folder that the `cd` and `-C` steps of a git call reach. */
function reachedDir(dirs, cwd, command) {
  const home = process.env.HOME || cwd;
  let dir = cwd;
  for (const step of dirs) {
    if (step === '$()' && /\bcd\s+"?\$\(\s*git rev-parse --show-toplevel\s*\)/.test(command)) {
      dir = git(dir, ['rev-parse', '--show-toplevel']).trim();
      continue;
    }
    const known = step.replace(/^(~|\$HOME|\$\{HOME\})(?=$|\/)/, home).replace(/^(\$PWD|\$\{PWD\})(?=$|\/)/, dir);
    if (/[$`*?[]/.test(known) || known.startsWith('-')) throw new ScanError('its folder is only known when the command runs; write the path out');
    dir = path.resolve(dir, known);
  }
  if (!fs.existsSync(dir)) throw new ScanError('its folder does not exist yet; run the commit as a command of its own');
  return dir;
}

/** The top level of the repository at `dir`, or null outside a repository. */
function topLevel(dir) {
  try {
    return utf8(git(dir, ['rev-parse', '--show-toplevel'])).trim();
  } catch (error) {
    if (/not a git repository/.test(error.message)) return null;
    throw error;
  }
}

const COMMIT_VALUE_LETTERS = 'mFCct';
const COMMIT_VALUE_FLAGS = new Set(['--message', '--file', '--author', '--date', '--reuse-message', '--reedit-message',
  '--fixup', '--squash', '--template', '--cleanup', '--trailer']);

/** Reads one cluster of short flags (`-am`): sets the options, returns true when it takes the next word. */
function readShortFlags(flags, options) {
  for (let i = 0; i < flags.length; i++) {
    const letter = flags[i];
    if (COMMIT_VALUE_LETTERS.includes(letter)) return i === flags.length - 1;
    if (letter === 'S' || letter === 'u') return false; // the rest is an optional value
    if (letter === 'a' || letter === 'p') options.all = true;
    if (letter === 'i') options.include = true;
  }
  return false;
}

/** What `git commit <args>` takes besides the index: { all, include, paths }. */
function commitOptions(args) {
  const options = { all: false, include: false, paths: [] };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') { options.paths.push(...args.slice(i + 1)); break; }
    if (['--all', '--patch', '--interactive'].includes(arg) || arg.startsWith('--pathspec-from-file')) options.all = true;
    else if (arg === '--include') options.include = true;
    else if (COMMIT_VALUE_FLAGS.has(arg)) i += 1;
    else if (/^-[A-Za-z]/.test(arg)) { if (readShortFlags(arg.slice(1), options)) i += 1; }
    else if (!arg.startsWith('-')) options.paths.push(arg);
  }
  // A path built at run time, or with pathspec magic: read every change instead.
  if (options.paths.some(isDynamic)) options.all = true;
  return options;
}
const isDynamic = (word) => /[$`]/.test(word) || word.startsWith(':');

/** What a `git add <args>` stages: { paths, untracked, forced }, or null for nothing. */
function addOptions(args) {
  const cut = args.indexOf('--');
  const flags = (cut < 0 ? args : args.slice(0, cut)).filter((a) => a.startsWith('-'));
  const words = cut < 0 ? args.filter((a) => !a.startsWith('-')) : [...args.slice(0, cut).filter((a) => !a.startsWith('-')), ...args.slice(cut + 1)];
  const short = (letter) => flags.some((f) => /^-[A-Za-z]+$/.test(f) && f.includes(letter));
  const update = short('u') || flags.includes('--update');
  const wide = update || short('A') || flags.includes('--all') || flags.some((f) => f.startsWith('--pathspec-from-file'));
  if (!words.length && !wide) return null;
  const paths = words.length && !words.some(isDynamic) ? words : [':/'];
  return { paths, untracked: !update, forced: short('f') || flags.includes('--force') };
}

/** Every run of lines that `commit` adds, given the `git add` calls of the same command. */
function commitRuns({ dir, args }, adds) {
  const { all, include, paths } = commitOptions(args);
  const born = spawnSync('git', ['-C', dir, 'rev-parse', '-q', '--verify', 'HEAD^{commit}'], { stdio: 'ignore' }).status === 0;
  const base = born ? 'HEAD' : git(dir, ['hash-object', '-t', 'tree', '--stdin']).trim();
  const added = adds.flatMap((add) => [...diffRuns(add.dir, [base, '--', ...add.paths]), ...(add.untracked ? untrackedRuns(add) : [])]);
  if (all) return [...diffRuns(dir, [base]), ...added];
  const named = paths.length ? diffRuns(dir, [base, '--', ...paths]) : [];
  if (paths.length && !include) return [...named, ...added];
  // What `git add` stages again replaces what the index holds now.
  const replaced = adds.filter((add) => add.dir === dir).flatMap((add) => add.paths);
  const index = replaced.includes(':/') ? [] : diffRuns(dir, ['--cached', base, '--', ':/', ...replaced.map((p) => `:(exclude)${p}`)]);
  return [...index, ...named, ...added];
}

// --- allowlist -------------------------------------------------------------------------------------

/** `*` matches within a folder, `**` across folders. */
function globRegExp(glob) {
  const source = glob.split(/(\*\*|\*|\?)/).map((part) => ({ '**': '.*', '*': '[^/]*', '?': '[^/]' }[part] ?? part.replace(/[.+^${}()|[\]\\]/g, '\\$&')));
  return new RegExp(`^${source.join('')}$`);
}

/** One line of the allowlist as a test on (finding, file), or null when it is not understood. */
function allowEntry(line) {
  const hash = /^sha256:([0-9a-f]{16,64})$/.exec(line);
  if (hash) return (finding) => hash[1].startsWith(finding.fingerprint) || finding.fingerprint.startsWith(hash[1]);
  const byPath = /^path:(\S+)(?:\s+(\S+))?$/.exec(line);
  // An entry that names no part of a path would switch the scan off.
  if (!byPath || !/[A-Za-z0-9]/.test(byPath[1]) || (byPath[2] && !RULE_IDS.includes(byPath[2]))) return null;
  const glob = globRegExp(byPath[1]);
  return (finding, file) => glob.test(file) && (!byPath[2] || byPath[2] === finding.rule);
}

/** The allowlist of the repository at `top`: { allows(finding, file), ignored: [line numbers] }. */
function readAllowlist(top) {
  const file = path.join(top, ALLOWLIST);
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n') : [];
  const entries = lines.map((text, i) => ({ line: i + 1, text: text.replace(/(^|\s)#.*$/, '').trim() })).filter(({ text }) => text)
    .map(({ line, text }) => ({ line, test: allowEntry(text) }));
  return {
    allows: (finding, name) => entries.some(({ test }) => test && test(finding, name)),
    ignored: entries.filter(({ test }) => !test).map(({ line }) => line),
  };
}

// --- verdict ---------------------------------------------------------------------------------------

/** The findings in `runs` that the repository's allowlist does not cover, one per value and file. */
function openFindings(runs, allowlist) {
  const open = new Map();
  for (const { file, start, lines } of runs) {
    for (const finding of findSecrets(lines)) {
      if (allowlist.allows(finding, file)) continue;
      const where = start ? `${file}:${start + finding.line - 1}` : file;
      if (!open.has(file + finding.fingerprint)) open.set(file + finding.fingerprint, { ...finding, where });
    }
  }
  return [...open.values()];
}

/** The reason text: where and what, never the value. */
function report(findings, allowlist) {
  const shown = findings.slice(0, MAX_REPORTED).map((f) => `${f.where} ${f.rule} (sha256:${f.fingerprint})`);
  if (findings.length > MAX_REPORTED) shown.push(`${findings.length - MAX_REPORTED} more`);
  const ignored = allowlist.ignored.length ? ` ${ALLOWLIST} has ignored allowlist lines: ${allowlist.ignored.join(', ')}.` : '';
  return `BLOCKED: this commit adds a secret: ${shown.join('; ')}. Take the value out, read it from the environment, and `
    + `stage again. If it was ever pushed, revoke it. If it is not a secret, ask the user before adding its sha256 to ${ALLOWLIST}.${ignored}`;
}
const cannotRun = (cause) => `BLOCKED: the secret scan could not run on this commit: ${cause}. It is blocked because nothing was read. `
  + 'Fix the cause, or ask the user to commit from their own terminal.';

/** True when a commit names its repository in a way this scan does not follow. */
function namesOtherRepository(line) {
  const option = (word) => /^(--git-dir|--work-tree|GIT_DIR=|GIT_WORK_TREE=|GIT_INDEX_FILE=)/.test(word);
  return (commandsOf(line) ?? []).some((words) => words.slice(0, Math.max(0, words.indexOf('commit'))).some(option));
}

const COMMAND_TEXT = '(the command itself)';

/** The reason to block a shell command that commits a secret, or null. */
function commandReason(command, cwd) {
  const line = withoutHeredocText(command);
  const tokens = expandPayloads(tokenize(line));
  const calls = followCd(tokens, gitInvocations(tokens));
  const commits = calls.filter(({ sub }) => sub === 'commit');
  if (!commits.length) return null;
  try {
    if (namesOtherRepository(line)) {
      throw new ScanError('it names another git directory, work tree or index');
    }
    for (const { args, dirs } of commits) {
      const dir = reachedDir(dirs, cwd, command);
      const top = topLevel(dir);
      if (!top) {
        if (calls.some(({ sub }) => ['init', 'clone', 'worktree'].includes(sub))) throw new ScanError('the same command makes the repository; run the commit as a command of its own');
        continue; // git itself refuses this commit
      }
      const allowlist = readAllowlist(top);
      const findings = openFindings([{ file: COMMAND_TEXT, start: 0, lines: command.split('\n') },
        ...commitRuns({ dir, args }, addsFor(calls, top, cwd, command))], allowlist);
      if (findings.length) return report(findings, allowlist);
    }
    return null;
  } catch (error) {
    return cannotRun(error instanceof ScanError ? error.message : `internal error (${error.code ?? error.name})`);
  }
}

/** The `git add` calls of the command that stage into the repository at `top`. */
function addsFor(calls, top, cwd, command) {
  const adds = [];
  for (const { sub, args, dirs } of calls) {
    const options = sub === 'add' || sub === 'stage' ? addOptions(args) : null;
    if (!options) continue;
    const dir = reachedDir(dirs, cwd, command);
    if (topLevel(dir) === top) adds.push({ dir, ...options });
  }
  return adds;
}

/** The reason to refuse the index of the repository at `cwd` (a git pre-commit hook), or null. */
function stagedReason(cwd) {
  const top = topLevel(cwd);
  if (!top) throw new ScanError('this is not a git repository');
  const allowlist = readAllowlist(top);
  const findings = openFindings(commitRuns({ dir: top, args: [] }, []), allowlist);
  return findings.length ? report(findings, allowlist) : null;
}

module.exports = { commandReason, findSecrets, RULE_IDS };

function mainStaged() {
  try {
    const reason = stagedReason(process.cwd());
    if (reason) process.stderr.write(`${reason}\n`);
    return reason ? 1 : 0;
  } catch (error) {
    process.stderr.write(`${cannotRun(error.message)}\n`);
    return 2;
  }
}

if (require.main === module) {
  if (process.argv[2] === '--staged') process.exit(mainStaged());
  const reason = commandReason(fs.readFileSync(0, 'utf8'), process.env.HOOK_CWD || process.cwd());
  process.stdout.write(reason ? `block: ${reason}\n` : 'allow\n');
}
