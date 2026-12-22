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
// Marks a command whose quotes different shells read differently: blocked too.
const UNSURE = "\u0000unsure";
const multiWord = (t: string): boolean => /\s/.test(t);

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

// --- Reader ------------------------------------------------------------------------------------
// One reader decides where every quote, expansion and command ends. A `$(...)` is read by the same
// readCommands() that reads the command line, so its end cannot drift from its content.

// More nesting than this is not read: the command is blocked, not allowed.
const MAX_NESTING = 64;
// A redirect is one token, `REDIRECT op REDIRECT target`, moved behind the words of its command: the
// words alone are the argv, whatever stood between them.
const REDIRECT = "\u0002";
const REDIRECT_OP = /^(?:&>>|&>|<<<|<<-|<<|<>|<&-|<&|<|>>|>&-|>&|>\||>)/;
const isRedirect = (token: string | undefined): boolean => token !== undefined && token[0] === REDIRECT;
const redirectOp = (token: string): string => token.split(REDIRECT)[1];
const redirectTarget = (token: string): string => token.slice(token.indexOf(REDIRECT, 1) + 1);
// The file descriptor glued to a redirect (`2>`, `{fd}>`) belongs to the operator, not to argv.
const REDIRECT_FD = /^(\d+|\{[A-Za-z_]\w*(\[[^\]]*\])?\})$/;
// `${name:-word}` and its siblings: the operators whose word is text, not a pattern.
const PARAMETER_WORD = /[!#]?(?:\w+|[@*#?$!-])(?:\[[^\]]*\])?:?[-=+?]/y;
// Words after which bash still expects a command, so `case` after them opens a case statement.
const BEFORE_COMMAND = new Set(["if", "then", "else", "elif", "while", "until", "do", "{", "!", "time"]);

/** A quote or an expansion that never ends: bash runs nothing from it, readScript() reads it as text. */
class Unterminated extends Error {}
/** The command cannot be read with certainty; `mark` is the token that makes classify() block. */
class Unreadable extends Error {
  mark: string;
  constructor(mark: string) {
    super("unreadable command");
    this.mark = mark;
  }
}

interface ReadContext {
  steps: number;
  limit: number;
  depth: number;
}

interface Reading {
  text: string;
  end: number;
}

interface Nest {
  open: string[];
  expect: "command" | "argument" | "subject" | "in" | "pattern";
}

interface ReadState {
  ctx: ReadContext;
  command: string;
  literal: Set<number>;
  at: number; // index of the construct being read
  tokens: string[];
  word: string | null; // null: no word in progress
  from: number; // index where the word starts
  op: string | null; // redirect operator waiting for its target
  redirects: string[]; // redirects of the current command
  bodies: string[][]; // token lists of the substitutions in the current command
  heredocs: Array<{ delim: string; strip: boolean }>; // their bodies start after the next newline
  // Inside `$(...)`: what is open, and what the next word is, to tell a case pattern's `)` from the end.
  nest: Nest | null;
}

/** Counts work, so that nested unterminated quotes cannot make the reader run for minutes. */
function tick(ctx: ReadContext): void {
  ctx.steps += 1;
  if (ctx.steps > ctx.limit) throw new Unreadable(TOO_DEEP);
}

function append(list: string[], items: string[]): void {
  for (const item of items) list.push(item);
}

/** Up to three characters from `i` without line continuations; next[k] is the index after character k. */
function ahead(command: string, i: number): { text: string; next: number[] } {
  let text = "";
  const next: number[] = [];
  for (let j = i; text.length < 3 && j < command.length;) {
    if (text && command.startsWith("\\\n", j)) { j += 2; continue; }
    text += command[j];
    j += 1;
    next.push(j);
  }
  return { text, next };
}

function newState(ctx: ReadContext, command: string, literal: Set<number>, nested: boolean): ReadState {
  return {
    ctx, command, literal,
    at: 0,
    tokens: [],
    word: null,
    from: 0,
    op: null,
    redirects: [],
    bodies: [],
    heredocs: [],
    nest: nested ? { open: [], expect: "command" } : null,
  };
}

/** Adds text to the word in progress; `i` is where the text starts in the command. */
function addText(st: ReadState, i: number, text: string): void {
  if (st.word === null) { st.word = ""; st.from = i; }
  st.word += text;
}

/** Ends the word in progress before index `i`: a redirect target, or a word of argv. */
function endWord(st: ReadState, i: number): void {
  if (st.word === null) return;
  if (st.op !== null) {
    st.redirects.push(REDIRECT + st.op + REDIRECT + st.word);
    st.op = null;
  } else {
    if (st.nest) noteWord(st.nest, st.command.slice(st.from, i).replace(/\\\n/g, ""));
    append(st.tokens, braceWords(st.word).map(asData));
  }
  st.word = null;
}

/** Ends the command before index `i`: its redirects, then its substitutions as commands in a subshell. */
function endCommand(st: ReadState, i: number): void {
  endWord(st, i);
  st.op = null;
  append(st.tokens, st.redirects);
  for (const body of st.bodies) {
    st.tokens.push("\n", "(");
    append(st.tokens, body);
    st.tokens.push(")");
  }
  st.redirects = [];
  st.bodies = [];
}

/** Follows `case WORD in PATTERN) ... esac` through the words of a substitution. */
function noteWord(nest: Nest, word: string): void {
  const inCase = nest.open[nest.open.length - 1] === "case";
  if (nest.expect === "subject") nest.expect = "in";
  else if (nest.expect === "in") nest.expect = word === "in" ? "pattern" : "argument";
  else if (word === "esac" && inCase && nest.expect !== "argument") { nest.open.pop(); nest.expect = "argument"; }
  else if (nest.expect !== "command") return;
  else if (word === "case") { nest.open.push("case"); nest.expect = "subject"; }
  else if (!BEFORE_COMMAND.has(word)) nest.expect = "argument";
}

/** Follows the operator at `i` through a substitution. Returns true for the `)` that ends it. */
function noteOperator(st: ReadState, nest: Nest, op: string, i: number): boolean {
  const { command } = st;
  const top = nest.open[nest.open.length - 1];
  if (op === "(") {
    const extglob = i > 0 && "?*+@!".includes(command[i - 1]);
    if (nest.expect === "pattern" && !extglob) return false; // `(pattern)`
    nest.open.push(nest.expect === "pattern" ? "pattern" : "(");
    if (nest.expect !== "pattern") nest.expect = command[i - 1] === "=" ? "argument" : "command";
  } else if (op === ")") {
    if (top === undefined) return true;
    if (top !== "case") { nest.open.pop(); nest.expect = top === "pattern" ? "pattern" : "command"; return false; }
    if (nest.expect !== "pattern") throw new Unreadable(UNSURE);
    nest.expect = "command";
  } else if (top === "case" && op === ";" && /[;&]/.test(ahead(command, i).text[1] ?? "")) {
    nest.expect = "pattern";
  } else if (nest.expect === "command" || nest.expect === "argument") {
    nest.expect = "command";
  }
  return false;
}

/** Index of the single quote that ends a string started before `from`. */
function singleEnd(command: string, from: number): number {
  const end = command.indexOf("'", from);
  if (end < 0) throw new Unterminated();
  return end;
}

/** `$'...'` with its text starting at `from`: { text, end }. */
function readAnsi(command: string, from: number): Reading {
  let text = "";
  for (let i = from; i < command.length; i++) {
    if (command[i] === "'") return { text, end: i };
    if (command[i] !== "\\") { text += command[i]; continue; }
    const [escaped, last] = ansiEscape(command, i);
    text += escaped;
    i = last;
  }
  throw new Unterminated();
}

/** `"..."` with its text starting at `from`: { text, end }. Its substitutions are added to st.bodies. */
function readDouble(st: ReadState, from: number): Reading {
  const { command } = st;
  let text = "";
  for (let i = from; i < command.length; i++) {
    tick(st.ctx);
    const c = command[i];
    if (c === '"') return { text, end: i };
    if (c === "\\") {
      const next = command[i + 1];
      if (next === "\n") { i += 1; continue; }
      if (next !== undefined && "\"\\$`".includes(next)) { text += next; i += 1; continue; }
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
function readExpansion(st: ReadState, i: number, quoted: boolean): Reading | null {
  const { ctx, command } = st;
  const c = command[i];
  if (c !== "$" && c !== "`" && c !== "<" && c !== ">") return null;
  if (ctx.depth >= MAX_NESTING) throw new Unreadable(TOO_DEEP);
  ctx.depth += 1;
  try {
    if (c === "`") return readBackticks(st, i + 1, quoted);
    const { text, next } = ahead(command, i);
    // `$$` is the process id: the character after it starts nothing with that `$`.
    if (text.startsWith("$$")) return { text: "$$", end: next[1] - 1 };
    if (text === "$((") return readArithmetic(st, next[2]) ?? readSubshell(st, next[1], next[2]);
    if (text.startsWith("$(") || (!quoted && /^[<>]\(/.test(text))) {
      const end = readSubstitution(st, next[1]);
      // An empty substitution leaves nothing: `g$()it` is `git`.
      return { text: end === next[1] ? "" : `${c}()`, end };
    }
    if (text.startsWith("$[")) return { text: "$(())", end: readCounted(st, next[1], "[", "]") };
    if (text.startsWith("${")) return readParameter(st, i, next[1], quoted);
    return null;
  } finally {
    ctx.depth -= 1;
  }
}

/** Reads the commands of a `$(` or `<(` that start at `from`; returns the index of its `)`. */
function readSubstitution(st: ReadState, from: number): number {
  const inner = newState(st.ctx, st.command, new Set(), true);
  const end = readCommands(inner, from);
  st.bodies.push(inner.tokens);
  return end;
}

/** `` `...` `` with its text starting at `from`: only a backslash hides the closing backtick. */
function readBackticks(st: ReadState, from: number, quoted: boolean): Reading {
  const { command } = st;
  let end = from;
  while (end < command.length && command[end] !== "`") end += command[end] === "\\" ? 2 : 1;
  if (end >= command.length) throw new Unterminated();
  const script = command.slice(from, end).replace(quoted ? /\\([`\\$"])/g : /\\([`\\$])/g, "$1");
  st.bodies.push(readScript(st.ctx, script));
  return { text: script === "" ? "" : "$()", end };
}

/**
 * `((...))` with its text starting at `from`, or null when the parentheses are nested subshells. bash
 * decides by counting parentheses, so this does too.
 */
function readArithmetic(st: ReadState, from: number): Reading | null {
  const { text } = ahead(st.command, countedEnd(st, from, "(", ")"));
  if (text[1] !== ")") return null;
  return { text: "$(())", end: ahead(st.command, readCounted(st, from, "(", ")")).next[1] - 1 };
}

/** `$((a); b)`: a substitution that starts with a subshell; its commands start at `from`. */
function readSubshell(st: ReadState, from: number, inner: number): Reading {
  const counted = countedEnd(st, countedEnd(st, inner, "(", ")") + 1, "(", ")");
  return { text: "$()", end: sameEnd(counted, () => readSubstitution(st, from)) };
}

/** The end of an arithmetic expression, with the substitutions in it. */
function readCounted(st: ReadState, from: number, open: string, close: string): number {
  return sameEnd(countedEnd(st, from, open, close), () => readPair(st, from, open, close, true, true));
}

/** The end that `read` finds, when it is the one bash finds by counting. Unsure otherwise. */
function sameEnd(counted: number, read: () => number): number {
  let end = -1;
  try {
    end = read();
  } catch (error) {
    if (!(error instanceof Unterminated)) throw error;
  }
  if (end !== counted) throw new Unreadable(UNSURE);
  return end;
}

/** Index of the `close` that balances the `open` before `from`: only quotes hide a bracket. */
function countedEnd(st: ReadState, from: number, open: string, close: string): number {
  const { command } = st;
  let depth = 1;
  for (let i = from; i < command.length; i++) {
    tick(st.ctx);
    const c = command[i];
    if (c === "\\") i += 1;
    else if (c === "'") i = singleEnd(command, i + 1);
    else if (c === '"') i = readDouble({ ...st, bodies: [] }, i + 1).end;
    else if (c === open) depth += 1;
    else if (c === close) depth -= 1;
    if (depth === 0) return i;
  }
  throw new Unterminated();
}

/** `${...}` at `start` with its text at `from`. */
function readParameter(st: ReadState, start: number, from: number, quoted: boolean): Reading {
  const { ctx, command } = st;
  // `${ command; }` and `${|command; }` run commands (bash 5.3, ksh).
  if (/[\s|]/.test(command[from] ?? "")) {
    const end = readPair({ ...st, bodies: [] }, from, "{", "}", quoted, false);
    st.bodies.push(readScript(ctx, command.slice(from, end).replace(/^\|/, "")));
    return { text: "$()", end };
  }
  PARAMETER_WORD.lastIndex = from;
  const word = PARAMETER_WORD.test(command) ? PARAMETER_WORD.lastIndex : -1;
  const end = readPair(st, from, null, "}", quoted, quoted && word >= 0);
  // Unquoted, the words of `${x:-gh pr merge 1}` become words of the command line.
  if (!quoted && word >= 0 && /\s/.test(command.slice(word, end))) st.bodies.push(readScript(ctx, command.slice(word, end)));
  return { text: command.slice(start, end + 1), end };
}

/**
 * Index of the `close` that ends text started before `from`; `open` (or null) nests. `quoted`: inside
 * "...". `expands`: single quotes do not stop expansions there, and shells disagree on whether they quote.
 */
function readPair(
  st: ReadState, from: number, open: string | null, close: string, quoted: boolean, expands: boolean,
): number {
  const { command } = st;
  let depth = 0;
  for (let i = from; i < command.length; i++) {
    tick(st.ctx);
    const c = command[i];
    if (c === "\\") i += 1;
    else if (c === close) { if (depth === 0) return i; depth -= 1; }
    else if (c === open) depth += 1;
    else if (c === '"') i = readDouble(st, i + 1).end;
    else if (c === "'") i = expands ? readExpandingSingle(st, i + 1, close) : singleEnd(command, i + 1);
    else if (!expands && c === "$" && command[i + 1] === "'") i = readAnsi(command, i + 2).end;
    else i = readExpansion(st, i, quoted)?.end ?? i;
  }
  throw new Unterminated();
}

/** A single-quoted part where expansions still run. Unsure when dropping the quotes would move the end. */
function readExpandingSingle(st: ReadState, from: number, close: string): number {
  const end = singleEnd(st.command, from);
  for (let i = from; i < end; i++) {
    const c = st.command[i];
    if (c === close || c === '"' || c === "\\") throw new Unreadable(UNSURE);
    i = readExpansion(st, i, true)?.end ?? i;
    if (i >= end) throw new Unreadable(UNSURE);
  }
  return end;
}

/** The delimiter of the heredoc `op` whose word starts at or after `from`; returns the last index used. */
function readHeredocStart(st: ReadState, op: string, from: number): number {
  const { command } = st;
  let j = from;
  while (command[j] === " " || command[j] === "\t" || command.startsWith("\\\n", j)) j += command[j] === "\\" ? 2 : 1;
  const start = j;
  let delim = "";
  while (j < command.length && !/[\s;&|()<>]/.test(command[j])) {
    const c = command[j];
    if (c === '"' || c === "'") {
      // A quoted part of the delimiter may hold spaces and operators (`<<'E O F'`).
      let stop = j + 1;
      while (stop < command.length && command[stop] !== c) stop += c === '"' && command[stop] === "\\" ? 2 : 1;
      if (stop >= command.length) throw new Unterminated();
      const part = command.slice(j + 1, stop);
      delim += c === '"' ? part.replace(/\\\n/g, "").replace(/\\(["\\$`])/g, "$1") : part;
      j = stop + 1;
    } else if (command.startsWith("$'", j)) {
      const { text, end } = readAnsi(command, j + 2);
      delim += text;
      j = end + 1;
    } else if (c === "\\") {
      if (command[j + 1] !== "\n") delim += command[j + 1] ?? "";
      j += 2;
    } else {
      delim += c;
      j += 1;
    }
  }
  // bash takes an expansion in the delimiter as text, and a delimiter with a newline never matches.
  if (/[\n`]|\$\{/.test(delim) || (delim.endsWith("$") && command[j] === "(")) throw new Unreadable(UNSURE);
  st.redirects.push(REDIRECT + op + REDIRECT + delim);
  if (j > start) st.heredocs.push({ delim, strip: op === "<<-" });
  return j - 1;
}

/** The bodies of the pending heredocs, read as scripts of their own; returns the last index used. */
function readHeredocBodies(st: ReadState, from: number): number {
  const { command } = st;
  let pos = from;
  for (const { delim, strip } of st.heredocs) {
    const lines: string[] = [];
    while (pos < command.length) {
      const nl = command.indexOf("\n", pos);
      const end = nl < 0 ? command.length : nl;
      const raw = command.slice(pos, end);
      const line = strip ? raw.replace(/^\t+/, "") : raw;
      // Inside `$(...)` bash also ends the body at `EOF)` and reads the rest of that line.
      if (st.nest && line !== delim && line.startsWith(delim) && line.includes(")", delim.length)) {
        pos = end - (line.length - delim.length);
        break;
      }
      pos = Math.min(end + 1, command.length);
      if (line === delim) break;
      lines.push(raw);
    }
    st.tokens.push("(");
    append(st.tokens, readScript(st.ctx, lines.join("\n")));
    st.tokens.push(")", "\n");
  }
  st.heredocs = [];
  return pos - 1;
}

/** True when the next word starts a command: only there is `((` arithmetic (in Python text it is not). */
function startsCommand(st: ReadState): boolean {
  const last = st.tokens[st.tokens.length - 1];
  return st.word === null && st.op === null
    && (last === undefined || SEPARATORS.has(last) || BEFORE_COMMAND.has(last) || last === "for");
}

/** A quoted string, an expansion or `((...))` at `i`: adds it to the word; returns its last index, or -1. */
function readQuoted(st: ReadState, i: number): number {
  const { command } = st;
  const c = command[i];
  if (c === "'") {
    const end = singleEnd(command, i + 1);
    addText(st, i, command.slice(i + 1, end));
    return end;
  }
  let found: Reading | null = null;
  if (c === '"') found = readDouble(st, i + 1);
  else if (c === "$" || c === "(") {
    const { text, next } = ahead(command, i);
    if (text.startsWith("$'")) found = readAnsi(command, next[1]);
    // $"..." is a locale string: bash reads it as a double-quoted string.
    else if (text.startsWith("$\"")) found = readDouble(st, next[1]);
    else if (text.startsWith("((") && startsCommand(st)) found = readArithmetic(st, next[1]);
  }
  found = found ?? readExpansion(st, i, false);
  if (!found) return -1;
  addText(st, i, found.text);
  return found.end;
}

/** A redirect operator at `i`: returns its last index (for a heredoc, the end of the delimiter), or -1. */
function readRedirect(st: ReadState, i: number): number {
  const { text, next } = ahead(st.command, i);
  // A heredoc whose delimiter never ends is read as a plain redirect.
  const op = st.literal.has(i) && text.startsWith("<<") ? "<" : REDIRECT_OP.exec(text)?.[0];
  if (!op) return -1;
  const fd = st.word !== null && st.op === null && op[0] !== "&" && REDIRECT_FD.test(st.command.slice(st.from, i).replace(/\\\n/g, ""));
  if (fd) st.word = null; else endWord(st, i);
  if (op === "<<" || op === "<<-") return readHeredocStart(st, op, next[op.length - 1]);
  // `>&-` closes a descriptor and takes no target: in `>&-git push` the next word is the program.
  if (op.endsWith("-")) st.redirects.push(REDIRECT + op + REDIRECT);
  else st.op = op;
  return next[op.length - 1] - 1;
}

/** The operator at `i`: [token, last index]. `&&` and `||` are two characters; `|&` is a pipe. */
function readOperator(command: string, i: number): [string, number] {
  const { text, next } = ahead(command, i);
  const pair = text.slice(0, 2);
  if (pair === "&&" || pair === "||") return [pair, next[1] - 1];
  return pair === "|&" ? ["|", next[1] - 1] : [command[i], i];
}

/** Consumes the construct at `i`; returns the index of its last character, or -1 at the closing `)`. */
function consume(st: ReadState, i: number): number {
  const { command } = st;
  const c = command[i];
  if (c === "\\") {
    const next = command[i + 1];
    if (next !== undefined && next !== "\n") addText(st, i, next);
    return next === undefined ? i : i + 1;
  }
  // A comment runs to the end of the line; a quote inside it opens nothing.
  if (c === "#" && st.word === null) {
    const nl = command.indexOf("\n", i);
    return nl < 0 ? command.length - 1 : nl - 1;
  }
  if (!st.literal.has(i)) {
    const end = readQuoted(st, i);
    if (end >= 0) return end;
  } else if (c === '"' || c === "'") return i;
  if (c === "<" || c === ">" || c === "&") {
    const end = readRedirect(st, i);
    if (end >= 0) return end;
  }
  if (c === "\n" || OPERATOR_CHARS.has(c)) {
    const [op, last] = readOperator(command, i);
    endCommand(st, i);
    if (st.nest && noteOperator(st, st.nest, op, i)) return -1;
    st.tokens.push(op);
    return c === "\n" && st.heredocs.length ? readHeredocBodies(st, i + 1) : last;
  }
  if (/\s/.test(c)) endWord(st, i); else addText(st, i, c);
  return i;
}

/** Reads commands into st.tokens. Inside `$(...)` it returns the index of the closing parenthesis. */
function readCommands(st: ReadState, from: number): number {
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
function readScript(ctx: ReadContext, command: string): string[] {
  const literal = new Set<number>();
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
export function tokenizeArgs(command: string): string[] {
  try {
    return readScript({ steps: 0, limit: 2e6 + 50 * command.length, depth: 0 }, command);
  } catch (error) {
    if (error instanceof Unreadable) return [error.mark];
    throw error;
  }
}

// A word can only spell an operator through quotes or escapes (`';'`, `\|`): it is data, so it is
// marked and never splits a command. Real operators are pushed by consume() and are never marked.
const DATA_MARK = "\u0001";
const asData = (word: string): string => (SEPARATORS.has(word) || isRedirect(word) ? DATA_MARK + word : word);
// The argv of a command ends at an operator or at the first of its redirects.
const endsArgv = (token: string): boolean => SEPARATORS.has(token) || isRedirect(token);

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
  if (isRedirect(token)) return false;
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

/** Start and end of argv (exclusive) of the command segment of every token, in one pass. */
function segments(tokens: string[]): Segments {
  const starts: number[] = new Array(tokens.length);
  const ends: number[] = new Array(tokens.length);
  let start = 0;
  for (let i = 0; i <= tokens.length; i++) {
    if (i < tokens.length && !SEPARATORS.has(tokens[i])) {
      starts[i] = start;
      continue;
    }
    let end = i;
    while (end > start && isRedirect(tokens[end - 1])) end -= 1;
    for (let k = start; k < i; k++) ends[k] = end;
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
  if (isRedirect(tokens[i])) return null;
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
  const redirects: string[] = [];
  for (let k = end; isRedirect(tokens[k]); k++) redirects.push(tokens[k]);
  const here = redirects.filter((t) => redirectOp(t) === "<<<");
  if (here.length) return { payloads: here.map(redirectTarget), stdin: false };
  // A shell reads its standard input when it is the program of its segment (or follows wrappers
  // such as sudo or timeout) and that segment reads a pipe, a redirect or a process substitution.
  const program = programIndex(tokens, start, end);
  const leads = i === program || WRAPPERS.has(baseName(tokens[program]));
  const redirected = redirects.some((t) => ["<", "<>", "<&"].includes(redirectOp(t))) || rest.some((t) => t.startsWith("<("));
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
    if (found.stdin) append(payloads, tokens.map((t) => (isRedirect(t) ? redirectTarget(t) : t)).filter(multiWord));
  }
  for (const payload of new Set(payloads)) {
    if (!SEPARATORS.has(payload)) append(out, ["\n", ...expandPayloads(tokenizeArgs(payload), depth - 1)]);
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
  if (opt === "-c" || opt === "--config-env") return endsArgv(tokens[j + 1]) ? "" : tokens[j + 1] ?? "";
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
      cd = dir === undefined || endsArgv(dir) ? ["~"] : [...cd, dir];
    }
    if (!isProgram(t, "git")) {
      i += 1;
      continue;
    }
    let j = i + 1;
    const config: string[] = [];
    while (j < tokens.length) {
      const opt = tokens[j];
      if (endsArgv(opt) || !opt.startsWith("-")) break;
      const entry = configEntry(tokens, j);
      if (entry !== null) config.push(entry);
      j += GIT_VALUE_FLAGS.has(opt) && j + 1 < tokens.length && !endsArgv(tokens[j + 1]) ? 2 : 1;
    }
    if (j >= tokens.length || endsArgv(tokens[j])) {
      i = j + 1;
      continue;
    }
    const sub = tokens[j];
    const args: string[] = [];
    let k = j + 1;
    while (k < tokens.length && !endsArgv(tokens[k])) args.push(tokens[k++]);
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
    while (k < tokens.length && !endsArgv(tokens[k])) args.push(tokens[k++]);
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
  if (tokens.includes(UNSURE)) return "quotes that shells read differently; write the command without nested quotes";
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
    const { command } = event.input as { command?: unknown };
    if (!command) return;

    // The host may read a handler that throws as "allow": a command the guard cannot judge is blocked,
    // as the shell hooks block when their helper gives no verdict.
    try {
      if (typeof command !== "string") throw new TypeError("the command is not text");
      const verdict = evaluateBashCall(command, bashCallOptions(process.cwd()));
      if (verdict) return { block: true, reason: verdict };
    } catch {
      return { block: true, reason: "BLOCKED: the git guard gave no verdict on this command. Use a simpler command or ask the user." };
    }
  });
}
