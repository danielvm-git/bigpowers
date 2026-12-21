// story: e82s03
// extensions/omp-hooks.ts
// bigpowers — Single OMP extension entry exposing source skills through the
// bigpowers_skill LLM tool and enforcing safety policy guards. Pi prompt
// templates own slash-command registration so each workflow appears once.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { execSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// Skills live at skills/<name>/SKILL.md — scan inside that directory, so
// only truly foreign entries (e.g. a stray node_modules symlink) need exclusion.
const EXCLUDED_DIRS = new Set([".git", "node_modules"]);

// story: e94s04
// ---------------------------------------------------------------------------
// Git argv normalization (BUG-2026-11-03-guard-git-flag-normalize, #184).
//
// Literal substring patterns cannot see a global flag in front of the
// subcommand (`git -C repo reset --hard`), a flag between the subcommand and the
// destructive option (`git reset -q --hard`), or an alternative spelling of the
// same act (`git checkout -- .`, `git branch --delete --force`). Tokenize the
// command, drop the global options, then judge (subcommand, arguments).
//
// scripts/lib/git-argv.js is the same rule table in Node for the shell hooks;
// scripts/test-guard-git-normalize.sh fails if the two disagree on any fixture.
// ---------------------------------------------------------------------------

const SEPARATORS = new Set([";", "&&", "||", "|", "&", "(", ")", "\n", "`"]);
const OPERATOR_CHARS = new Set([";", "&", "|", "(", ")", "`"]);
// Programs that run a command string given with -c, from a here-string, a pipe or a redirect.
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "ash", "mksh", "yash", "posh", "fish",
  "csh", "tcsh", "script"]);
// Programs that run a command string given as an argument: their arguments are one command.
const RUNNERS = new Set(["watch", "su", "flock", "tmux", "screen", "ssh", "pwsh", "powershell", "parallel",
  "npx", "npm"]);
// Programs that run the next program unchanged; a shell after them still reads the pipe.
const WRAPPERS = new Set(["sudo", "doas", "env", "command", "exec", "nohup", "time", "timeout", "nice",
  "stdbuf", "xargs", "unbuffer"]);
// `. file` and `source file` run a here-string, a pipe or a redirect.
const STDIN_SOURCES = new Set([".", "source"]);
const MAX_PAYLOAD_DEPTH = 3;
// Marks a payload left unread at the depth limit: the command is blocked, not allowed.
const TOO_DEEP = "\u0000too-deep";
const multiWord = (t: string): boolean => /\s/.test(t);

interface SplitState {
  tokens: string[];
  word: string | null; // null: no word in progress
  quote: '"' | "'" | "$'" | null;
  heredocs: Array<{ delim: string; strip: boolean }>;
  bodies: string[];
}

// A word can only spell an operator through quotes or escapes (`';'`, `\|`): it is data, so it is
// marked and never splits a command. Real operators are pushed by consumeChar() and are never marked.
const DATA_MARK = "\u0001";
const asData = (word: string): string =>
  SEPARATORS.has(word) || word === "<<" || word === "<<<" ? DATA_MARK + word : word;

function flushWord(st: SplitState): void {
  if (st.word !== null) st.tokens.push(...braceWords(st.word).map(asData));
  st.word = null;
}

/** The operator starting at `i`: `&&` and `||` are two characters, everything else one. */
function readOperator(command: string, i: number): string {
  const pair = command.slice(i, i + 2);
  return pair === "&&" || pair === "||" ? pair : command[i];
}

const ANSI_ESCAPES: Record<string, string> = {
  n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", e: "\x1b", E: "\x1b", f: "\f", v: "\v",
};

/** The character for code point `hex`, or "" when it is out of range. */
function fromHex(hex: string): string {
  const code = parseInt(hex, 16);
  return code <= 0x10ffff ? String.fromCodePoint(code) : "";
}

/** One backslash escape inside $'...' starting after the backslash at `i`: [text, last index used]. */
function ansiEscape(command: string, i: number): [string, number] {
  const c = command[i + 1];
  if (c !== undefined && c in ANSI_ESCAPES) return [ANSI_ESCAPES[c], i + 1];
  const width = c === "x" ? 2 : c === "u" ? 4 : c === "U" ? 8 : 0;
  const hex = width ? new RegExp(`^[0-9a-fA-F]{1,${width}}`).exec(command.slice(i + 2, i + 2 + width)) : null;
  if (hex) return [fromHex(hex[0]), i + 1 + hex[0].length];
  const oct = /^[0-7]{1,3}/.exec(command.slice(i + 1, i + 4));
  if (oct) return [String.fromCharCode(parseInt(oct[0], 8)), i + oct[0].length];
  return c === undefined ? ["", i] : [c, i + 1];
}

/** Index of the backtick that closes one opened before `from` (or the command length). */
function closingBacktick(command: string, from: number): number {
  for (let j = from; j < command.length; j++) {
    if (command[j] === "\\") j += 1;
    else if (command[j] === "`") return j;
  }
  return command.length;
}

/** Index of the parenthesis that closes a `$(` opened before `from` (or the command length). */
function closingParen(command: string, from: number): number {
  let depth = 1;
  for (let j = from; j < command.length; j++) {
    const c = command[j];
    if (c === "\\") j += 1;
    else if (c === "'") {
      const k = command.indexOf("'", j + 1);
      j = k < 0 ? command.length : k;
    } else if (c === "(") depth += 1;
    else if (c === ")" && --depth === 0) return j;
  }
  return command.length;
}

/** Inside a quote. Returns the index of the last character consumed. */
function consumeQuoted(st: SplitState, command: string, i: number): number {
  const ch = command[i];
  const next = command[i + 1];
  if (ch === st.quote || (st.quote === "$'" && ch === "'")) {
    st.quote = null;
    return i;
  }
  // Inside double quotes, $(...) and `...` still run: their text is read as commands too.
  if (st.quote === '"' && (ch === "`" || (ch === "$" && next === "("))) {
    const from = ch === "`" ? i + 1 : i + 2;
    const end = ch === "`" ? closingBacktick(command, from) : closingParen(command, from);
    st.bodies.push(command.slice(from, end));
    st.word = (st.word ?? "") + command.slice(i, end + 1);
    return end;
  }
  if (ch !== "\\" || st.quote === "'") {
    st.word = (st.word ?? "") + ch;
    return i;
  }
  if (st.quote === "$'") {
    const [text, last] = ansiEscape(command, i);
    st.word = (st.word ?? "") + text;
    return last;
  }
  if (next !== undefined && '"\\$`'.includes(next)) {
    st.word = (st.word ?? "") + next;
    return i + 1;
  }
  if (next === "\n") return i + 1;
  st.word = (st.word ?? "") + ch;
  return i;
}

/** `<<WORD`, `<<-WORD`, `<<'WORD'` at `i`: records the delimiter and returns the last index used. */
function readHeredocStart(st: SplitState, command: string, i: number): number {
  let j = i + 2;
  const strip = command[j] === "-";
  if (strip) j += 1;
  while (command[j] === " " || command[j] === "\t") j += 1;
  let delim = "";
  while (j < command.length && !/[\s;&|()<>]/.test(command[j])) {
    const c = command[j];
    if (c === '"' || c === "'") {
      // A quoted part of the delimiter may hold spaces and operators (`<<'E O F'`).
      const close = command.indexOf(c, j + 1);
      const stop = close < 0 ? command.length : close;
      delim += command.slice(j + 1, stop);
      j = stop + 1;
    } else if (c === "\\") {
      delim += command[j + 1] ?? "";
      j += 2;
    } else {
      delim += c;
      j += 1;
    }
  }
  flushWord(st);
  st.tokens.push("<<");
  if (delim) st.heredocs.push({ delim, strip });
  return j - 1;
}

/** After the newline at `i`, the bodies of pending heredocs: kept apart, returns the last index used. */
function readHeredocBodies(st: SplitState, command: string, i: number): number {
  let pos = i + 1;
  for (const { delim, strip } of st.heredocs) {
    const lines: string[] = [];
    while (pos < command.length) {
      const end = command.indexOf("\n", pos);
      const line = command.slice(pos, end < 0 ? command.length : end);
      pos = end < 0 ? command.length : end + 1;
      if ((strip ? line.replace(/^\t+/, "") : line) === delim) break;
      lines.push(line);
    }
    st.bodies.push(lines.join("\n"));
  }
  st.heredocs = [];
  return pos - 1;
}

/** Consume the character at `i`; returns the index of the last character consumed. */
function consumeChar(st: SplitState, command: string, i: number): number {
  const ch = command[i];
  if (st.quote) return consumeQuoted(st, command, i);
  if (ch === "\\") {
    const next = command[i + 1];
    if (next !== undefined && next !== "\n") st.word = (st.word ?? "") + next;
    return next === undefined ? i : i + 1;
  }
  // A comment runs to the end of the line; a quote inside it opens nothing.
  if (ch === "#" && st.word === null) {
    const nl = command.indexOf("\n", i);
    return nl < 0 ? command.length - 1 : nl - 1;
  }
  if (ch === "$" && command[i + 1] === "'") {
    st.quote = "$'";
    st.word = st.word ?? "";
    return i + 1;
  }
  // $"..." is a locale string: bash reads it as a double-quoted string.
  if (ch === "$" && command[i + 1] === '"') {
    st.quote = '"';
    st.word = st.word ?? "";
    return i + 1;
  }
  // A here-string operator is a token of its own, also when glued (`bash<<<'...'`).
  if (command.startsWith("<<<", i)) {
    flushWord(st);
    st.tokens.push("<<<");
    return i + 2;
  }
  if (command.startsWith("<<", i)) return readHeredocStart(st, command, i);
  if (ch === '"' || ch === "'") {
    st.quote = ch;
    st.word = st.word ?? "";
    return i;
  }
  if (ch === "\n" || OPERATOR_CHARS.has(ch)) {
    flushWord(st);
    const op = readOperator(command, i);
    st.tokens.push(op);
    return ch === "\n" && st.heredocs.length ? readHeredocBodies(st, command, i) : i + op.length - 1;
  }
  if (/\s/.test(ch)) flushWord(st);
  else st.word = (st.word ?? "") + ch;
  return i;
}

/**
 * Quote-aware split. Unquoted operators and newlines are tokens of their own even when glued to a
 * word, so `git status;git push -f` is two commands (BUG-2026-12-20-guard-argv-bypass-separators).
 * A heredoc body is tokenized on its own after the command, so its quotes cannot hide later lines.
 * A quoting error degrades to whitespace splitting, never to eval.
 */
export function tokenizeArgs(command: string): string[] {
  const st: SplitState = { tokens: [], word: null, quote: null, heredocs: [], bodies: [] };
  for (let i = 0; i < command.length; i++) i = consumeChar(st, command, i);
  flushWord(st);
  const tokens = st.tokens;
  for (const body of st.bodies) tokens.push("\n", ...tokenizeArgs(body));
  return tokens;
}

const MAX_BRACE_WORDS = 256;

/** The first `{a,b}` group of a word that holds a comma at its own level, or null. */
function braceGroup(word: string): { start: number; end: number; parts: string[] } | null {
  for (let s = 0; s < word.length; s++) {
    if (word[s] !== "{") continue;
    let depth = 0;
    const cuts = [s];
    for (let e = s; e < word.length; e++) {
      if (word[e] === "{") depth += 1;
      else if (word[e] === "," && depth === 1) cuts.push(e);
      else if (word[e] === "}" && --depth === 0) {
        if (cuts.length === 1) break;
        cuts.push(e);
        return { start: s, end: e, parts: cuts.slice(1).map((c, k) => word.slice(cuts[k] + 1, c)) };
      }
    }
  }
  return null;
}

/** Brace expansion of a word, nested groups included (`{{gh,},}` is `gh`); too many words mark TOO_DEEP. */
function braceWords(word: string): string[] {
  if (/\s/.test(word)) return [word];
  const out: string[] = [];
  const expand = (w: string): void => {
    const g = braceGroup(w);
    if (!g) {
      out.push(w);
      return;
    }
    for (const part of g.parts) {
      if (out.length > MAX_BRACE_WORDS) return;
      expand(w.slice(0, g.start) + part + w.slice(g.end + 1));
    }
  };
  expand(word);
  if (out.length > MAX_BRACE_WORDS) return [TOO_DEEP];
  return out.filter((w) => w !== "");
}

const baseName = (token: string): string => (token.split("/").pop() ?? "").toLowerCase();

/** True when a shell glob (`g[h]`, `g?t`) can match `name`. */
function globMatches(glob: string, name: string): boolean {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    const end = c === "[" ? glob.indexOf("]", i + 1) : -1;
    if (c === "*") re += ".*";
    else if (c === "?") re += ".";
    else if (end > i) {
      re += `[${glob.slice(i + 1, end).replace(/^!/, "^").replace(/\\/g, "\\\\")}]`;
      i = end;
    } else re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  try {
    return new RegExp(`^${re}$`).test(name);
  } catch {
    return true;
  }
}

/** True when the token runs `name` (`git`, `/usr/bin/git`, `GIT`, `g[i]t`). */
function isProgram(token: string, name: string): boolean {
  const base = baseName(token);
  return base === name || (/[*?[]/.test(base) && globMatches(base, name));
}

/** True when `arg` is the long option `full` or a prefix git accepts for it (`--har` for `--hard`). */
function longOpt(arg: string, full: string): boolean {
  const name = arg.split("=")[0];
  return name === full || (name.startsWith("--") && name.length >= 4 && full.startsWith(name));
}
const hasLong = (args: string[], full: string): boolean => args.some((a) => longOpt(a, full));

interface Segments {
  starts: number[];
  ends: number[];
}

/** Start and end (exclusive) of the command segment of every token, in one pass. */
function segments(tokens: string[]): Segments {
  const starts: number[] = new Array(tokens.length);
  const ends: number[] = new Array(tokens.length);
  let start = 0;
  for (let i = 0; i <= tokens.length; i++) {
    if (i < tokens.length && !SEPARATORS.has(tokens[i])) {
      starts[i] = start;
      continue;
    }
    for (let k = start; k < i; k++) ends[k] = i;
    if (i < tokens.length) {
      starts[i] = i;
      ends[i] = i;
    }
    start = i + 1;
  }
  return { starts, ends };
}

/** Index of the `-c` payload of a shell invocation starting at `i`, skipping `--`; -1 if none. */
function shellPayloadIndex(tokens: string[], i: number, end: number): number {
  for (let j = i + 1; j < end; j++) {
    if (!/^-[A-Za-z]*c[A-Za-z]*$/.test(tokens[j])) continue;
    let k = j + 1;
    while (tokens[k] === "--") k += 1;
    return k < end ? k : -1;
  }
  return -1;
}

/** The string `env -S`, `env -iS`, `env --split-string` splits into a command, or undefined. */
function envSplitString(tokens: string[], i: number, end: number): string | undefined {
  for (let j = i + 1; j < end; j++) {
    const t = tokens[j];
    if (t === "--split-string" || /^-[A-Za-z]*S$/.test(t)) return tokens[j + 1];
    if (t.startsWith("--split-string=")) return t.slice("--split-string=".length);
    const glued = /^-[A-Za-z]*S(.+)$/.exec(t);
    if (glued) return glued[1];
  }
  return undefined;
}

/** Index of the program word of the segment starting at `start`, after `VAR=value` assignments. */
function programIndex(tokens: string[], start: number, end: number): number {
  let k = start;
  while (k < end - 1 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[k])) k += 1;
  return k;
}

interface PayloadHit {
  payloads: string[];
  stdin: boolean;
}

/**
 * What a program at `i` runs from text, or null. `stdin` is true for a shell that reads a pipe, a
 * redirect or a process substitution (its commands are other words of the line).
 */
function payloadOf(tokens: string[], i: number, seg: Segments): PayloadHit | null {
  const name = baseName(tokens[i]);
  const source = STDIN_SOURCES.has(tokens[i]);
  if (name !== "eval" && name !== "env" && !RUNNERS.has(name) && !SHELLS.has(name) && !source) return null;
  const start = seg.starts[i];
  const end = seg.ends[i];
  const rest = tokens.slice(i + 1, end);
  // eval and the runners join their arguments into one command string.
  if (name === "eval" || RUNNERS.has(name)) return { payloads: rest.length ? [rest.join(" ")] : [], stdin: false };
  if (name === "env") {
    const split = envSplitString(tokens, i, end);
    if (split !== undefined) return { payloads: [split], stdin: false };
  }
  if (!SHELLS.has(name) && !source) return null;
  const at = source ? -1 : shellPayloadIndex(tokens, i, end);
  if (at >= 0) return { payloads: [tokens[at]], stdin: false };
  const here = rest.indexOf("<<<");
  if (here >= 0 && here + 1 < rest.length) return { payloads: [rest[here + 1]], stdin: false };
  // A shell reads its standard input when it is the program of its segment (or follows wrappers
  // such as sudo or timeout) and that segment reads a pipe, a redirect or a process substitution.
  const program = programIndex(tokens, start, end);
  const leads = i === program || WRAPPERS.has(baseName(tokens[program]));
  const redirected = rest.some((t) => /^<(?!<)/.test(t));
  const piped = tokens[start - 1] === "|" && (!source || tokens[i + 1] === "/dev/stdin");
  return { payloads: [], stdin: leads && (piped || redirected) };
}

/**
 * The value of a `name=value` word when it holds more than one word (`GIT_SSH_COMMAND='gh pr merge 1'`,
 * `-c core.pager='...'`): such values are often run as commands, so they are read as commands too.
 */
function assignedText(token: string): string | null {
  const m = /^[A-Za-z_][\w.-]*=([\s\S]*\s[\s\S]*)$/.exec(token);
  return m ? m[1] : null;
}

/** True when some token starts a payload that was not read. */
function hasPayload(tokens: string[]): boolean {
  const seg = segments(tokens);
  if (tokens.some(assignedText)) return true;
  return tokens.some((_, i) => {
    const found = payloadOf(tokens, i, seg);
    return Boolean(found && (found.payloads.length || found.stdin));
  });
}

/** Tokens of every payload (`bash -c`, `eval`, `env -S`, runners, here-strings, pipes), as further commands. */
export function expandPayloads(tokens: string[], depth = MAX_PAYLOAD_DEPTH): string[] {
  if (depth === 0) return hasPayload(tokens) ? [...tokens, "\n", TOO_DEEP] : tokens;
  const out = tokens.slice();
  const payloads = tokens.map(assignedText).filter((t): t is string => t !== null);
  const seg = segments(tokens);
  for (let i = 0; i < tokens.length; i++) {
    const found = payloadOf(tokens, i, seg);
    if (!found) continue;
    payloads.push(...found.payloads);
    // A shell reading a pipe or a redirect: every multi-word token of the line may be a command.
    if (found.stdin) payloads.push(...tokens.filter(multiWord));
  }
  for (const payload of new Set(payloads)) {
    if (!SEPARATORS.has(payload)) out.push("\n", ...expandPayloads(tokenizeArgs(payload), depth - 1));
  }
  return out;
}

// Global options that consume the next token as their value. Any other leading `-` token is a
// global option without a value: git adds options (--no-advice, --attr-source=), and an unknown one
// must not be read as the subcommand.
const GIT_VALUE_FLAGS = new Set([
  "-C", "-c", "--exec-path", "--git-dir", "--work-tree", "--namespace",
  "--super-prefix", "--config-env",
]);

/** The config entry a global option sets (`-c key=value`, `-ckey=value`, `--config-env=key=ENV`), or null. */
function configEntry(tokens: string[], j: number): string | null {
  const opt = tokens[j];
  if (opt === "-c" || opt === "--config-env") return SEPARATORS.has(tokens[j + 1]) ? "" : tokens[j + 1] ?? "";
  if (opt.startsWith("--config-env=")) return opt.slice("--config-env=".length);
  if (opt.startsWith("-c")) return opt.slice(2);
  return null;
}

/** The directories `-C` options move git to, in order. */
function gitDirs(tokens: string[], from: number, to: number): string[] {
  const dirs: string[] = [];
  for (let j = from; j < to; j++) if (tokens[j] === "-C" && j + 1 < to) dirs.push(tokens[j + 1]);
  return dirs;
}

export interface GitInvocation {
  sub: string;
  args: string[];
  config: string[];
  dirs: string[];
}

/**
 * Every git invocation in a command, with global options stripped. `dirs` lists the directory changes
 * before it (a `cd` at the start of an earlier segment, then its `-C` options); a subshell's `cd`
 * ends with the subshell.
 */
export function gitInvocations(tokens: string[]): GitInvocation[] {
  const found: GitInvocation[] = [];
  const saved: string[][] = [];
  let cd: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    const segStart = i === 0 || SEPARATORS.has(tokens[i - 1]);
    if (t === "(") saved.push(cd);
    else if (t === ")") cd = saved.pop() ?? [];
    else if (segStart && t === "cd") {
      const dir = tokens[i + 1];
      cd = dir === undefined || SEPARATORS.has(dir) ? ["~"] : [...cd, dir];
    }
    if (!isProgram(t, "git")) {
      i += 1;
      continue;
    }
    let j = i + 1;
    const config: string[] = [];
    while (j < tokens.length) {
      const opt = tokens[j];
      if (SEPARATORS.has(opt) || !opt.startsWith("-")) break;
      const entry = configEntry(tokens, j);
      if (entry !== null) config.push(entry);
      j += GIT_VALUE_FLAGS.has(opt) && j + 1 < tokens.length && !SEPARATORS.has(tokens[j + 1]) ? 2 : 1;
    }
    if (j >= tokens.length || SEPARATORS.has(tokens[j])) {
      i = j + 1;
      continue;
    }
    const sub = tokens[j];
    const args: string[] = [];
    let k = j + 1;
    while (k < tokens.length && !SEPARATORS.has(tokens[k])) args.push(tokens[k++]);
    found.push({ sub, args, config, dirs: [...cd, ...gitDirs(tokens, i + 1, j)] });
    i = k;
  }
  return found;
}

/** Commands git itself runs from its arguments: `rebase --exec`, `submodule foreach`, `bisect run`. */
function gitPayloads(sub: string, args: string[]): string[] {
  if (sub === "rebase") {
    const out: string[] = [];
    for (let j = 0; j < args.length; j++) {
      const a = args[j];
      if (a === "-x" || a === "--exec") out.push(args[j + 1] ?? "");
      else if (a.startsWith("--exec=")) out.push(a.slice("--exec=".length));
      else if (/^-x./.test(a)) out.push(a.slice(2));
    }
    return out;
  }
  const at = sub === "submodule" ? args.indexOf("foreach") : sub === "bisect" && args[0] === "run" ? 0 : -1;
  if (at < 0) return [];
  const rest = args.slice(at + 1);
  while (rest[0] && rest[0].startsWith("-")) rest.shift();
  return rest.length ? [rest.join(" ")] : [];
}

function shortFlagHas(args: string[], letter: string): boolean {
  return args.some((a) => a.startsWith("-") && !a.startsWith("--") && a.slice(1).includes(letter));
}

const GIT_PROTECTED = new Set(["main", "master"]);
const PUSH_VALUE_FLAGS = new Set(["-o", "--push-option", "--repo", "--receive-pack", "--exec"]);
// Config keys that decide what a push sends, or define a command.
const PUSH_CONFIG = /^remote\..+\.(push|mirror)$/;
const ALIAS_CONFIG = /^alias\./;
// Config that loads another config file, which can define aliases.
const INCLUDE_CONFIG = /^include(if\..*)?\.path$/;
// push.default values that can send a branch other than the current one to its upstream or namesake.
const WIDE_PUSH_DEFAULT = new Set(["matching", "upstream", "tracking"]);
const configKey = (entry: string): string => entry.split("=")[0].toLowerCase();
// Pathspecs that name the whole working tree.
const WHOLE_TREE = new Set([".", "./", ":/", ":/.", ":/*", "*", ":(top)"]);

/** True for a `git config` call that only reads. */
function configReadOnly(args: string[]): boolean {
  const reads = ["--get", "--get-all", "--get-regexp", "--get-urlmatch", "--list", "-l"];
  return args.some((a) => reads.includes(a)) || ["get", "list"].includes(args[0]);
}

/** True for a `git config` write that defines a command or decides what a push sends. */
function riskyConfigWrite(args: string[]): boolean {
  if (configReadOnly(args)) return false;
  const lower = args.map((a) => a.toLowerCase());
  if (lower.some((a) => ALIAS_CONFIG.test(a) || PUSH_CONFIG.test(a) || INCLUDE_CONFIG.test(a))) return true;
  return lower.includes("push.default") && lower.some((a) => WIDE_PUSH_DEFAULT.has(a));
}

/** Block reason for git restore: work is lost unless only the index is restored. */
function classifyRestore(args: string[]): string | null {
  const worktree = hasLong(args, "--worktree") || shortFlagHas(args, "W");
  const stagedOnly = (hasLong(args, "--staged") || shortFlagHas(args, "S")) && !worktree;
  return worktree || (!stagedOnly && args.some((a) => WHOLE_TREE.has(a))) ? "git restore discards local changes" : null;
}

/** Block reason for one normalized git invocation, or null. Mirror git-argv.js. */
export function classifyGitInvocation(sub: string, args: string[]): string | null {
  const wholeTree = args.some((a) => WHOLE_TREE.has(a));
  if (sub === "reset" && hasLong(args, "--hard")) return "git reset --hard discards uncommitted work";
  if (sub === "clean" && (shortFlagHas(args, "f") || hasLong(args, "--force"))) {
    return "git clean -f deletes untracked files";
  }
  if (sub === "branch") {
    const del = hasLong(args, "--delete") || shortFlagHas(args, "d");
    const force = hasLong(args, "--force") || shortFlagHas(args, "f");
    if (shortFlagHas(args, "D") || (del && force)) return "git branch -D deletes an unmerged branch";
  }
  if (sub === "checkout") {
    if (shortFlagHas(args, "f") || hasLong(args, "--force")) return "git checkout -f discards local changes";
    if (wholeTree) return "git checkout . discards local changes";
  }
  if (sub === "restore") return classifyRestore(args);
  if (sub === "switch" && (shortFlagHas(args, "f") || hasLong(args, "--force") || hasLong(args, "--discard-changes"))) {
    return "git switch -f discards local changes";
  }
  if (sub === "config" && riskyConfigWrite(args)) {
    return "git config alias.*, include.path, remote.*.push or push.default changes what a git command runs";
  }
  if (sub === "push") {
    // A + refspec forces the update (`+main`, `HEAD:+main`); a bare -f, --force or + overrides a lease.
    const forcedRefspec = args.some((a) => !a.startsWith("-") && /(^|:)\+[^+]/.test(a));
    if (shortFlagHas(args, "f") || hasLong(args, "--force") || forcedRefspec) {
      return "force push rewrites remote history";
    }
    if (hasLong(args, "--mirror")) return "git push --mirror overwrites and deletes remote refs";
  }
  return null;
}

/** The refspecs of a push: the positional arguments after the remote. */
function pushRefspecs(args: string[]): string[] {
  const positional: string[] = [];
  for (let j = 0; j < args.length; j++) {
    if (PUSH_VALUE_FLAGS.has(args[j])) j += 1;
    else if (!args[j].startsWith("-")) positional.push(args[j]);
  }
  return positional.slice(1);
}

/** The branch a refspec updates on the remote, as git resolves it (`HEAD` and `@` are `branch`). */
function pushTarget(refspec: string, branch: string): string {
  const dst = refspec.replace(/^\+/, "").split(":").pop() ?? "";
  const name = dst === "HEAD" || dst === "@" ? branch : dst;
  return name.replace(/^refs\//, "").replace(/^heads\//, "");
}

/** Block reason for a push that reaches a protected branch, given the current branch. Mirror git-argv.js. */
export function protectedPush(args: string[], branch: string): string | null {
  const reason = "direct push to a protected branch; use kickoff-branch + release-branch";
  if (hasLong(args, "--all") || hasLong(args, "--branches") || hasLong(args, "--mirror")) return reason;
  const refspecs = pushRefspecs(args);
  if (refspecs.length === 0) return GIT_PROTECTED.has(branch) ? reason : null;
  const reaches = (r: string): boolean => {
    const t = pushTarget(r, branch);
    return GIT_PROTECTED.has(t) || t.includes("*");
  };
  return refspecs.some(reaches) ? reason : null;
}

/** Block reason for config given on the command line: an alias, or a push refspec on a push. */
function configReason(sub: string, config: string[]): string | null {
  if (config.some((e) => ALIAS_CONFIG.test(configKey(e)) || INCLUDE_CONFIG.test(configKey(e)))) {
    return "git -c alias.* or include.path defines a command the guard cannot read";
  }
  if (sub !== "push") return null;
  const widePush = (e: string): boolean =>
    configKey(e) === "push.default" && WIDE_PUSH_DEFAULT.has(e.slice(e.indexOf("=") + 1).toLowerCase());
  return config.some((e) => PUSH_CONFIG.test(configKey(e)) || widePush(e))
    ? "git -c remote.*.push or push.default decides what the push sends" : null;
}

/** Block reason for an environment assignment that configures git (`GIT_CONFIG_KEY_0=alias.x`). */
function envConfigReason(tokens: string[]): string | null {
  const configures = (t: string): boolean => /^GIT_CONFIG_(PARAMETERS|COUNT|KEY_\d+|VALUE_\d+)=/.test(t)
    || (/^GIT_CONFIG(_GLOBAL|_SYSTEM)?=/.test(t) && t.slice(t.indexOf("=") + 1) !== "/dev/null");
  return tokens.some(configures) ? "git configuration from the environment can define aliases the guard cannot read" : null;
}

/** Block reason for a push to, or a commit on, a protected branch (outside land mode). */
function protectedReason(sub: string, args: string[], branch: string): string | null {
  if (sub === "push") return protectedPush(args, branch);
  return sub === "commit" && GIT_PROTECTED.has(branch) ? `direct commit to the protected branch ${branch}; use a feature branch` : null;
}

const GH_VALUE_FLAGS = new Set(["-R", "--repo", "--hostname"]);
const MERGE_ENDPOINT = /(^|\/)(pulls\/[^/\s]+\/merge|repos\/[^/\s]+\/[^/\s]+\/merges)$/;
const GRAPHQL_MERGE = /\b(mergePullRequest|mergeBranch|enablePullRequestAutoMerge|enqueuePullRequest)\b/;
const MERGE_HINT = "run: bash scripts/merge-pr.sh <pr-number>";

/** An API path as the server reads it: decoded, lower case, no query or fragment, no empty or dot segments. */
function apiPath(arg: string): string {
  let path = arg;
  try {
    path = decodeURIComponent(arg);
  } catch {
    // not percent-encoded: keep it
  }
  const segments: string[] = [];
  for (const seg of path.split(/[?#]/)[0].toLowerCase().split("/")) {
    if (seg === "..") segments.pop();
    else if (seg !== "." && seg !== "") segments.push(seg);
  }
  return segments.join("/");
}

/** The argument list of every `gh` invocation. */
export function ghInvocations(tokens: string[]): string[][] {
  const found: string[][] = [];
  let i = 0;
  while (i < tokens.length) {
    if (!isProgram(tokens[i], "gh")) {
      i += 1;
      continue;
    }
    const args: string[] = [];
    let k = i + 1;
    while (k < tokens.length && !SEPARATORS.has(tokens[k])) args.push(tokens[k++]);
    found.push(args);
    i = k;
  }
  return found;
}

/** The first two positional arguments of a gh command line, skipping flags and their values. */
function ghPositionals(args: string[]): string[] {
  const positional: string[] = [];
  for (let j = 0; j < args.length && positional.length < 2; j++) {
    const a = args[j];
    if (!a.startsWith("-")) positional.push(a);
    else if (GH_VALUE_FLAGS.has(a)) j += 1;
  }
  return positional;
}

// Flags of `gh pr merge` that take a value: the value is data, not a flag (`--body --help`).
const GH_MERGE_VALUE_FLAGS = new Set(["-A", "--author-email", "-b", "--body", "-F", "--body-file",
  "-t", "--subject", "--match-head-commit", "-R", "--repo"]);

// A group of short flags whose last letter takes a value reads the next word as that value (`-sb --help`).
const takesValue = (a: string): boolean => GH_MERGE_VALUE_FLAGS.has(a) || /^-[A-Za-z]*[AbFtR]$/.test(a);

/** The arguments in flag or positional position, with the values of value-taking flags removed. */
function withoutFlagValues(args: string[]): string[] {
  const out: string[] = [];
  for (let j = 0; j < args.length; j++) {
    if (takesValue(args[j])) j += 1;
    else out.push(args[j]);
  }
  return out;
}

/** Block reason for one gh invocation, or null. Mirror git-argv.js. */
export function classifyGhInvocation(args: string[]): string | null {
  const [group, action] = ghPositionals(args);
  if (group === "pr" && action === "merge") {
    const flags = withoutFlagValues(args);
    if (flags.includes("--help") || flags.includes("--disable-auto")) return null;
    return `gh pr merge skips the risk tier and the CI lock; ${MERGE_HINT}`;
  }
  if (group === "api" && args.some((a) => MERGE_ENDPOINT.test(apiPath(a)) || GRAPHQL_MERGE.test(a))) {
    return `merging through the GitHub API skips the risk tier and the CI lock; ${MERGE_HINT}`;
  }
  return null;
}

export interface GuardOptions {
  land?: boolean;
  /** The session's branch. */
  branch?: string;
  /** The branch a list of `cd`/`-C` steps reaches, or undefined to judge `branch`. */
  branchOf?: (dirs: string[]) => string | undefined;
}

/**
 * The verdict for a whole shell command, in the order of git-argv.js classify(): a reason to block,
 * or null. `land` allows the protected rules; `branch` is the current branch they judge.
 */
export function dangerousCommand(command: string, opts: GuardOptions = {}, depth = MAX_PAYLOAD_DEPTH): string | null {
  const tokens = expandPayloads(tokenizeArgs(command));
  if (tokens.includes(TOO_DEEP) || depth === 0) return "shell payloads nested too deep to read";
  const envReason = envConfigReason(tokens);
  if (envReason) return envReason;
  const branch = opts.branch ?? "";
  for (const { sub, args, config, dirs } of gitInvocations(tokens)) {
    const at = dirs.length ? opts.branchOf?.(dirs) ?? branch : branch;
    const reason = configReason(sub, config) ?? classifyGitInvocation(sub, args)
      ?? (opts.land ? null : protectedReason(sub, args, at));
    if (reason) return reason;
    for (const payload of gitPayloads(sub, args)) {
      const inner = dangerousCommand(payload, opts, depth - 1);
      if (inner) return inner;
    }
  }
  const gh = ghInvocations(tokens);
  for (const args of gh) {
    const reason = classifyGhInvocation(args);
    if (reason) return reason;
  }
  // A GraphQL document can reach gh api on standard input (`-F query=@-`, a heredoc, a pipe).
  if (gh.some((args) => ghPositionals(args)[0] === "api") && GRAPHQL_MERGE.test(command)) {
    return `merging through the GitHub API skips the risk tier and the CI lock; ${MERGE_HINT}`;
  }
  return null;
}

// Conventional Commits specifies `type(scope)!:`, but many repositories write
// `type!(scope):`. Accept both; the leading type is what matters.
const CONVENTIONAL_RE =
  /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)!?(?:\([^)]+\))?!?:\s.+/;


// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SkillMeta {
  name: string;
  description: string;
  /** Filesystem path to the skill's SKILL.md. */
  path: string;
  /** Full SKILL.md content (body only, frontmatter stripped). */
  markdown: string;
}

// ---------------------------------------------------------------------------
// YAML frontmatter
// ---------------------------------------------------------------------------

/**
 * Conservatively reads the `name` and `description` keys from YAML-style
 * frontmatter delimited by `---`.  Only single-line values are handled;
 * a multi-line YAML value silently yields the directory name as fallback.
 */
function parseFrontmatter(
  content: string,
  dirName: string,
): { name: string; description: string } {
  const lines = content.split("\n");
  if (lines[0]?.trim() !== "---") {
    return { name: dirName, description: "" };
  }

  const endIdx = lines.indexOf("---", 1);
  if (endIdx === -1) {
    return { name: dirName, description: "" };
  }

  let name = dirName;
  let description = "";

  for (let i = 1; i < endIdx; i++) {
    const line = lines[i];
    const nameMatch = line.match(/^name:\s*(.+)$/);
    if (nameMatch) {
      name = nameMatch[1].trim();
      continue;
    }
    const descMatch = line.match(/^description:\s*(.+)$/);
    if (descMatch) {
      description = descMatch[1].trim();
      continue;
    }
  }

  return { name, description };
}

/** Returns the SKILL.md body below the closing `---` frontmatter line. */
function stripFrontmatter(content: string): string {
  const lines = content.split("\n");
  if (lines[0]?.trim() !== "---") return content;
  const endIdx = lines.indexOf("---", 1);
  if (endIdx === -1) return content;
  // Skip both `---` lines and one blank line if present.
  let start = endIdx + 1;
  if (lines[start]?.trim() === "") start++;
  return lines.slice(start).join("\n");
}

// ---------------------------------------------------------------------------
// Skill discovery
// ---------------------------------------------------------------------------

function collectSkillMd(dirPath: string): string | null {
  const mdPath = join(dirPath, "SKILL.md");
  try {
    const st = statSync(mdPath);
    if (!st.isFile()) return null;
    return readFileSync(mdPath, "utf-8");
  } catch {
    return null;
  }
}

/**
 * Scans `skillsRoot` (expected: `<package-root>/skills/`) for immediate
 * subdirectories that contain a SKILL.md file.
 */
function discoverSkills(skillsRoot: string): SkillMeta[] {
  const entries = readdirSync(skillsRoot);
  const result: SkillMeta[] = [];

  for (const entry of entries) {
    if (EXCLUDED_DIRS.has(entry)) continue;

    const absPath = join(skillsRoot, entry);
    let st;
    try {
      st = statSync(absPath);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;

    const content = collectSkillMd(absPath);
    if (content === null) continue;

    const { name, description } = parseFrontmatter(content, entry);
    const markdown = stripFrontmatter(content);

    result.push({ name, description, path: join(absPath, "SKILL.md"), markdown });
  }

  return result;
}

function pluginRoot(): string {
  return dirname(dirname(fileURLToPath(import.meta.url)));
}

// ---------------------------------------------------------------------------
// Git safety helpers
// ---------------------------------------------------------------------------

/**
 * The directory a list of `cd`/`-C` steps reaches from `cwd`, or undefined when a step is built at
 * run time or the directory does not exist. Mirror branchResolver() in git-argv.js.
 */
function resolveSteps(cwd: string, dirs: string[]): string | undefined {
  if (dirs.some((d) => /[$`*?[]/.test(d))) return undefined;
  const home = process.env.HOME || cwd;
  const dir = dirs.reduce((acc, d) => resolve(acc, d.replace(/^~(?=$|\/)/, home)), cwd);
  try {
    return statSync(dir).isDirectory() ? dir : undefined;
  } catch {
    return undefined;
  }
}

/** The options the tool_call handler passes to evaluateBashCall() for a session rooted at `root`. */
export function bashCallOptions(root: string): BashCallOptions {
  const hasRepo = inGitRepo(root);
  return {
    landMode: process.env.GIT_BIGPOWERS_LAND === "1",
    hasRepo,
    // `undefined` means "there is no repo here"; the guard then only judges the argv rules.
    sessionBranch: () => (hasRepo ? currentBranch(root) : undefined),
    branchOf: (dirs) => {
      const dir = resolveSteps(root, dirs);
      const branch = dir ? currentBranch(dir) : "unknown";
      return branch === "unknown" ? undefined : branch;
    },
  };
}

function inGitRepo(cwd?: string): boolean {
  try {
    execSync("git rev-parse --git-dir", {
      cwd,
      encoding: "utf-8",
      timeout: 3000,
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

function currentBranch(cwd: string): string {
  // Probing a directory that is not a repository makes git print
  // "fatal: not a git repository (or any of the parent directories): .git".
  // execSync inherits fd 2 when no stdio option is given, so that message is
  // painted straight over the TUI input line and vanishes on the next redraw
  // (BUG-2026-11-03-omp-hooks-stderr-leak, issue #189). Ask inGitRepo() first —
  // it is silent — so a non-repo target spawns no git process at all.
  if (!inGitRepo(cwd)) return "unknown";
  try {
    return execSync("git rev-parse --abbrev-ref HEAD", {
      encoding: "utf-8",
      timeout: 3000,
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unknown";
  }
}

export interface BashCallOptions {
  landMode: boolean;
  hasRepo: boolean;
  /** The session's branch, or undefined when there is no repository. */
  sessionBranch: () => string | undefined;
  /** The branch a list of `cd`/`-C` steps reaches, or undefined to judge the session's branch. */
  branchOf?: (dirs: string[]) => string | undefined;
}

/** Everything the tool_call handler decides, as a pure function (testable). */
export function evaluateBashCall(command: string, opts: BashCallOptions): string | null {
  // The protected rules judge the session's branch, or the repository a cd or git -C moves to, as the
  // shell hooks do (GIT_GUARD_BRANCH, GIT_GUARD_CWD).
  const branch = opts.hasRepo ? opts.sessionBranch() ?? "" : "";
  const gitReason = dangerousCommand(command, { land: opts.landMode, branch, branchOf: opts.branchOf });
  if (gitReason) return `BLOCKED: ${gitReason}. Use a safer approach or ask the user.`;

  if (!opts.hasRepo) return null;

  if (/git\s+commit/.test(command)) {
    const msg = extractCommitMessage(command);
    if (msg) {
      if (!CONVENTIONAL_RE.test(msg)) {
        return `BLOCKED: Commit subject '${msg.split("\n")[0]}' must follow Conventional Commits: <type>(<scope>): <subject>.`;
      }
      if (msg.split("\n")[0].length > 72) {
        return "BLOCKED: Commit subject line must be \u226472 characters.";
      }
    }
  }
  return null;
}

function extractCommitMessage(command: string): string | null {
  const dq = command.match(/-m\s+"([^"]+)"/);
  if (dq) return dq[1];
  const sq = command.match(/-m\s+'([^']+)'/);
  return sq ? sq[1] : null;
}

// ---------------------------------------------------------------------------
// Prompt builder
// ---------------------------------------------------------------------------

function buildSkillPrompt(skill: SkillMeta, args: string): string {
  const header = [
    `Activate skill: ${skill.name}`,
    `Description: ${skill.description}`,
    "",
    "--- SKILL.md ---",
  ].join("\n");

  const body = skill.markdown;

  let footer = "";
  if (args.trim()) {
    footer = `\n\n--- USER ARGUMENTS ---\n${args.trim()}`;
  }

  return `${header}\n${body}${footer}`;
}

// ---------------------------------------------------------------------------

async function injectSkillPrompt(
  pi: ExtensionAPI,
  prompt: string,
): Promise<{ injected: boolean; via: "sendUserMessage" | "sendMessage" | "none" }> {
  try {
    await pi.sendUserMessage(prompt);
    return { injected: true, via: "sendUserMessage" };
  } catch {
    try {
      await pi.sendMessage(
        {
          customType: "bigpowers.skill",
          content: prompt,
          display: true,
          attribution: "user",
        },
        { deliverAs: "nextTurn", triggerTurn: true },
      );
      return { injected: true, via: "sendMessage" };
    } catch {
      return { injected: false, via: "none" };
    }
  }
}

// ---------------------------------------------------------------------------
// Extension factory
// ---------------------------------------------------------------------------

export default function bigpowers(pi: ExtensionAPI) {
  // NOTE: Do not call action methods (setLabel, sendUserMessage, setModel, …)
  // in the factory body. pi installs throwing stubs for them during extension
  // loading and only binds real implementations afterward — a load-time call
  // aborts the whole pi startup (BUG-2026-09-05, #119). Only registration
  // methods (registerCommand/registerTool/on/registerFlag) are valid here;
  // perform actions inside event/command handlers via the runtime-bound `pi`.

  // Discover skills from skills/ in the installed plugin package root.
  const skills = discoverSkills(join(pluginRoot(), "skills"));

  // ----- bigpowers_skill tool --------------------------------------------

  pi.registerTool({
    name: "bigpowers_skill",
    label: "Bigpowers Skill",
    description:
      "Interact with bigpowers source skills. Use 'list' to enumerate available skills, 'get' to retrieve a skill's full markdown, and 'run' to activate a skill with arguments.",
    parameters: Type.Object({
      action: Type.Union(
        [Type.Literal("list"), Type.Literal("get"), Type.Literal("run")],
        {
          description:
            "Operation: list all skills, get one skill, or run a skill with arguments",
        },
      ),
      skill: Type.Optional(
        Type.String({
          description: "Skill name — required for 'get' and 'run' actions",
        }),
      ),
      args: Type.Optional(
        Type.String({
          description: "User arguments passed to the skill — only used with 'run'",
        }),
      ),
    }),
    async execute(_id, params, _signal, _onUpdate, _ctx) {
      const { action, skill: skillName, args } = params;

      switch (action) {
        case "list": {
          const listing = skills.map((s) => ({
            name: s.name,
            description: s.description,
          }));
          return {
            content: [{ type: "text", text: JSON.stringify(listing, null, 2) }],
            details: { skills: listing },
          };
        }

        case "get": {
          if (!skillName) {
            return {
              content: [{ type: "text", text: "Error: 'skill' parameter is required for 'get' action." }],
              details: { error: "missing_skill_param" },
            };
          }
          const found = skills.find((s) => s.name === skillName);
          if (!found) {
            return {
              content: [
                {
                  type: "text",
                  text: `Error: skill '${skillName}' not found. Use 'list' to see available skills.`,
                },
              ],
              details: { error: "skill_not_found", skill: skillName },
            };
          }
          return {
            content: [
              { type: "text", text: `# ${found.name}\n\n${found.description}\n\n---\n\n${found.markdown}` },
            ],
            details: { name: found.name, description: found.description },
          };
        }

        case "run": {
          if (!skillName) {
            return {
              content: [{ type: "text", text: "Error: 'skill' parameter is required for 'run' action." }],
              details: { error: "missing_skill_param" },
            };
          }
          const found = skills.find((s) => s.name === skillName);
          if (!found) {
            return {
              content: [
                {
                  type: "text",
                  text: `Error: skill '${skillName}' not found. Use 'list' to see available skills.`,
                },
              ],
              details: { error: "skill_not_found", skill: skillName },
            };
          }
          const prompt = buildSkillPrompt(found, args ?? "");
          const { injected, via } = await injectSkillPrompt(pi, prompt);
          return {
            content: [{ type: "text", text: prompt }],
            details: { skill: found.name, injected, via },
          };
        }
      }
    },
  });

  // ----- Event handlers --------------------------------------------------

  pi.on("session_start", async (_event, ctx) => {
    const count = skills.length;
    ctx.ui.notify(`bigpowers: ${count} skills loaded`, "info");
  });

  pi.on("tool_call", (event) => {
    if (event.toolName !== "bash") return;
    const { command } = event.input as { command?: string };
    if (!command) return;

    const verdict = evaluateBashCall(command, bashCallOptions(process.cwd()));
    if (verdict) return { block: true, reason: verdict };
  });
}
