// story: e82s03 e86s03 e86s04
// extensions/omp-hooks.ts
// bigpowers — Single OMP extension entry exposing source skills through the
// bigpowers_skill LLM tool and enforcing safety policy guards. Pi prompt
// templates own slash-command registration so each workflow appears once.
import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { execFileSync, execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, normalize, resolve } from "node:path";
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

// Stands before the `( ... )` that holds the commands of a substitution, behind the command it is part of.
const SUBSTITUTION = "$(";
const SEPARATORS = new Set([";", "&&", "||", "|", "&", "(", ")", "\n", "`", SUBSTITUTION]);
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
  heredocs: HeredocBody[]; // every heredoc body read, by the number in its HEREDOC token
}

interface HeredocBody {
  commands: string[];
  data: string[] | null; // the commands it still runs when it is only text, or null when that is unsure
}

/** The commands of a substitution; `heredoc`: the body it prints, when it is one quoted `$(cat <<EOF)`. */
interface Body {
  tokens: string[];
  heredoc: number | null;
}

/** A git or gh command that takes heredoc bodies as message text; `next` is the index of the operator after it. */
interface MessageCommand {
  at: number;
  next: number;
  bodies: number[];
}

interface HeredocStart {
  delim: string;
  strip: boolean;
  quoted: boolean;
  plain: boolean;
  id: number;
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
  bodies: Body[]; // the substitutions in the current command
  heredocs: HeredocStart[]; // their bodies start after the next newline
  own: number[]; // heredocs of the current command
  messages: MessageCommand[];
  grouped: boolean; // a parenthesis outside a substitution: a subshell, a function or a case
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
    own: [],
    messages: [],
    grouped: false,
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
  const message = messageCommand(st);
  append(st.tokens, st.redirects);
  for (const body of st.bodies) {
    st.tokens.push(SUBSTITUTION, "(");
    append(st.tokens, body.tokens);
    st.tokens.push(")");
  }
  if (message) st.messages.push({ ...message, next: st.tokens.length });
  st.redirects = [];
  st.bodies = [];
  st.own = [];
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
    const known = st.bodies.length;
    const found = readExpansion(st, i, true);
    text += found ? found.text : c;
    if (found) i = found.end;
    // Only here does the output of a substitution stay text: not in arithmetic or inside ${...}.
    if (found && found.text === "$()" && st.ctx.depth === 0) {
      for (const body of st.bodies.slice(known)) body.heredoc = printedHeredoc(body.tokens);
    }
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
  st.bodies.push({ tokens: inner.tokens, heredoc: null });
  return end;
}

/** `` `...` `` with its text starting at `from`: only a backslash hides the closing backtick. */
function readBackticks(st: ReadState, from: number, quoted: boolean): Reading {
  const { command } = st;
  let end = from;
  while (end < command.length && command[end] !== "`") end += command[end] === "\\" ? 2 : 1;
  if (end >= command.length) throw new Unterminated();
  const script = command.slice(from, end).replace(quoted ? /\\([`\\$"])/g : /\\([`\\$])/g, "$1");
  st.bodies.push({ tokens: readScript(st.ctx, script).tokens, heredoc: null });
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
    st.bodies.push({ tokens: readScript(ctx, command.slice(from, end).replace(/^\|/, "")).tokens, heredoc: null });
    return { text: "$()", end };
  }
  PARAMETER_WORD.lastIndex = from;
  const word = PARAMETER_WORD.test(command) ? PARAMETER_WORD.lastIndex : -1;
  const end = readPair(st, from, null, "}", quoted, quoted && word >= 0);
  // Unquoted, the words of `${x:-gh pr merge 1}` become words of the command line.
  if (!quoted && word >= 0 && /\s/.test(command.slice(word, end))) {
    st.bodies.push({ tokens: readScript(ctx, command.slice(word, end)).tokens, heredoc: null });
  }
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
  if (j > start) {
    const word = command.slice(start, j);
    const id = st.ctx.heredocs.push({ commands: [], data: null }) - 1;
    st.heredocs.push({ delim, strip: op === "<<-", quoted: word !== delim, plain: PLAIN_DELIMITER.test(word), id });
    st.own.push(id);
  }
  return j - 1;
}

// The delimiters every shell reads the same way; a body after any other one is always read as commands.
const PLAIN_DELIMITER = /^(\w+|'\w+'|"\w+"|\\\w+)$/;

/** The commands of a heredoc body, read as a script of its own. Prose that cannot be read is one mark. */
function heredocCommands(ctx: ReadContext, text: string): string[] {
  try {
    return ["(", ...readScript(ctx, text).tokens, ")"];
  } catch (error) {
    if (error instanceof Unreadable) return [error.mark];
    throw error;
  }
}

/** The substitutions that the shell runs in the body of an unquoted heredoc, or null when that is unsure. */
function heredocSubstitutions(ctx: ReadContext, text: string): string[] | null {
  const inner = newState(ctx, text, new Set<number>(), false);
  try {
    for (let i = 0; i < text.length; i++) {
      tick(ctx);
      if (text[i] === "\\") { i += 1; continue; }
      const found = readExpansion(inner, i, true);
      if (!found) continue;
      if (text[i] === "`" && text.slice(i, found.end).includes("\\")) return null;
      i = found.end;
    }
  } catch (error) {
    if (error instanceof Unterminated || error instanceof Unreadable) return null;
    throw error;
  }
  return inner.bodies.flatMap((body) => ["\n", "(", ...body.tokens, ")"]);
}

/**
 * What a heredoc body can run: `commands` when something may run its text, `data` when it is only text.
 * An unquoted body runs its substitutions either way, also after a `#`, which is no comment there.
 */
function heredocBody(ctx: ReadContext, text: string, start: HeredocStart): HeredocBody {
  const commands = heredocCommands(ctx, text);
  if (start.quoted) return { commands, data: start.plain ? [] : null };
  const run = heredocSubstitutions(ctx, text);
  // A continued line can move the end of the body, and shells read quotes in `${...}` differently.
  const unsure = !start.plain || /\\\n|\$\{(?!\w+\})/.test(text);
  return { commands: [...commands, ...(run ?? [])], data: unsure ? null : run };
}

/** The bodies of the pending heredocs, one HEREDOC token each; returns the last index used. */
function readHeredocBodies(st: ReadState, from: number): number {
  const { command } = st;
  let pos = from;
  for (const start of st.heredocs) {
    const { delim, strip, id } = start;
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
    const text = lines.join("\n");
    st.ctx.heredocs[id] = heredocBody(st.ctx, text, start);
    st.tokens.push(HEREDOC + id, "\n");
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
    if (op === "(" || op === ")") st.grouped = true;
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
 * The state after a whole script, its tokens in `tokens`. bash rejects a script with an unterminated
 * quote, but the text may be prose (a heredoc body, an argument): the opening character is then read
 * as text, so that it cannot hide what follows it.
 */
function readScript(ctx: ReadContext, command: string): ReadState {
  const literal = new Set<number>();
  for (;;) {
    const st = newState(ctx, command, literal, false);
    try {
      readCommands(st, 0);
      return st;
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
 * With `messages`, a heredoc body that is only message text (see messageCommand) is left out.
 */
export function tokenizeArgs(command: string, messages = false): string[] {
  try {
    const ctx: ReadContext = { steps: 0, limit: 2e6 + 50 * command.length, depth: 0, heredocs: [] };
    const st = readScript(ctx, command);
    return withHeredocs(st.tokens, ctx.heredocs, new Set(messages ? messageBodies(st) : []));
  } catch (error) {
    if (error instanceof Unreadable) return [error.mark];
    throw error;
  }
}

// A word can only spell an operator through quotes or escapes (`';'`, `\|`): it is data, so it is
// marked and never splits a command. Real operators are pushed by consume() and are never marked.
const DATA_MARK = "\u0001";
const asData = (word: string): string => (SEPARATORS.has(word) || isRedirect(word) || word[0] === HEREDOC ? DATA_MARK + word : word);
// The argv of a command ends at an operator or at the first of its redirects.
const endsArgv = (token: string): boolean => SEPARATORS.has(token) || isRedirect(token);

// --- Heredocs that are message text ------------------------------------------------------------
// A heredoc body is read as commands, unless its text can only become the message of one of the
// commands below: as its standard input (`-F -`) or as a quoted `"$(cat <<EOF ...)"` argument. Every
// check here is a list of what is known to be safe; anything else is read as commands.

// Stands for a heredoc body in the tokens of a script, with its number; withHeredocs() replaces it.
const HEREDOC = "\u0003";

/** What the options of a message command are; an option in no list makes the command unknown. */
interface MessageOptions {
  values: Set<string>;
  flags: Set<string>;
  files: Set<string>; // options that read a file, where `-` is the standard input
}

const words = (text: string): Set<string> => new Set(text.split(" "));
const GIT_MESSAGE: MessageOptions = {
  values: words("--message --file --author --date"),
  flags: words("--all --amend --no-edit --signoff --quiet --allow-empty --no-verify --annotate --sign --no-gpg-sign"),
  files: words("-F --file"),
};
const GH_MESSAGE: MessageOptions = {
  values: words("-t --title -b --body -F --body-file -B --base -H --head -l --label -a --assignee -r --reviewer "
    + "-R --repo -m --milestone -p --project --add-label --remove-label --add-assignee --add-reviewer"),
  flags: words("-d --draft -f --fill --edit-last"),
  files: words("-F --body-file"),
};
const GH_REVIEW: MessageOptions = {
  values: words("-b --body -F --body-file -R --repo"),
  flags: words("-a --approve -r --request-changes -c --comment"),
  files: words("-F --body-file"),
};
const GH_MESSAGE_COMMANDS = new Set(["pr create", "pr edit", "pr comment", "issue create", "issue edit", "issue comment"]);

/** The options of the message command in `argv` and the index of its first argument, or null. */
function messageOptions(argv: string[]): { options: MessageOptions; from: number } | null {
  if (argv[0] === "gh") {
    const name = argv.slice(1, 3).join(" ");
    if (name === "pr review") return { options: GH_REVIEW, from: 3 };
    return GH_MESSAGE_COMMANDS.has(name) ? { options: GH_MESSAGE, from: 3 } : null;
  }
  if (argv[0] !== "git") return null;
  let j = 1;
  while (argv[j] === "-C") j += 2;
  return argv[j] === "commit" || argv[j] === "tag" ? { options: GIT_MESSAGE, from: j + 1 } : null;
}

/** The option and the glued value of an argument: `--file=-`, and for git `-am` and `-F-`. */
function splitOption(arg: string, options: MessageOptions): { name: string; value: string | null } {
  const long = /^(--[\w-]+)=([\s\S]*)$/.exec(arg);
  if (long) return { name: long[1], value: long[2] };
  const short = options === GIT_MESSAGE ? /^-[aqsn]*([mF])([\s\S]*)$/.exec(arg) : null;
  return short ? { name: `-${short[1]}`, value: short[2] || null } : { name: arg, value: null };
}

/** Whether a message command reads its message from standard input; null when some argument is not known. */
function readsMessage(args: string[], options: MessageOptions): boolean | null {
  let stdin = false;
  for (let j = 0; j < args.length; j++) {
    const { name, value } = splitOption(args[j], options);
    if (options.values.has(name) || (options === GIT_MESSAGE && /^-[mF]$/.test(name))) {
      if (value === null) j += 1;
      const text = value ?? args[j];
      if (text === undefined) return null;
      if (options.files.has(name) && (text === "-" || text === "/dev/stdin")) stdin = true;
    } else if (name.startsWith("-") ? !(options.flags.has(name) || (options === GIT_MESSAGE && /^-[aqsn]+$/.test(name)))
      // The output of a substitution in any other place can be an option (`--edit`).
      : /[$<>]\(/.test(name)) return null;
  }
  return stdin;
}

/** True for a redirect that keeps the output of a command away from files and programs. */
function keepsOutput(redirect: string): boolean {
  const op = redirectOp(redirect);
  const target = redirectTarget(redirect);
  return op === "<<" || op === "<<-" || op === ">&-" || (op.includes(">") && target === "/dev/null")
    || (op === ">&" && /^\d$/.test(target));
}

/** The number of the heredoc whose body is all that a substitution prints (`cat <<EOF`), or null. */
function printedHeredoc(tokens: string[]): number | null {
  const [program, from, body, ...rest] = tokens.filter((t) => t !== "\n");
  const prints = program === "cat" && isRedirect(from) && /^<<-?$/.test(redirectOp(from))
    && body !== undefined && body[0] === HEREDOC && rest.length === 0;
  return prints ? Number(body.slice(1)) : null;
}

/** The current command, when it takes a heredoc as message text: where it starts, and the bodies it takes. */
function messageCommand(st: ReadState): { at: number; bodies: number[] } | null {
  if (st.nest || !(st.own.length || st.bodies.some((b) => b.heredoc !== null))) return null;
  let at = st.tokens.length;
  while (at > 0 && !SEPARATORS.has(st.tokens[at - 1])) at -= 1;
  const argv = st.tokens.slice(at);
  const known = messageOptions(argv);
  const stdin = known && readsMessage(argv.slice(known.from), known.options);
  if (stdin === null || !st.redirects.every(keepsOutput)) return null;
  const printed = st.bodies.map((b) => b.heredoc).filter((id): id is number => id !== null);
  return { at, bodies: stdin ? [...printed, ...st.own] : printed };
}

// Programs that only filter the output of a message command.
const FILTERS = new Set(["tail", "head", "grep", "cat", "wc"]);
// Words that can give `git`, `gh` or `cat` another meaning, capture their output, or run stored text.
const REDEFINES = new Set([...BEFORE_COMMAND, "for", "case", "select", "function", "coproc", "alias", "hash",
  "enable", "exec", "eval", "source", ".", "trap"]);
const REDEFINING_VALUE = /^(PATH|EDITOR|VISUAL|(BASH|GIT|GH)_\w*|\w*aliases|functions|commands)(\[[^\]]*\])?\+?=/;

/** True when the pipeline of a message command ends in filters whose output goes nowhere else. */
function staysText(tokens: string[], next: number): boolean {
  let i = next;
  while (tokens[i] === "|") {
    if (!FILTERS.has(tokens[i + 1])) return false;
    for (i += 1; i < tokens.length && !SEPARATORS.has(tokens[i]); i++) {
      if (isRedirect(tokens[i]) ? !keepsOutput(tokens[i]) : /[$<>]\(|`/.test(tokens[i])) return false;
    }
  }
  return true;
}

/** The numbers of the heredocs that are message text and nothing else in a whole script. */
function messageBodies(st: ReadState): number[] {
  const { tokens, command } = st;
  if (!st.messages.length || st.grouped) return [];
  // The message stays in reach: `$_` is the last argument of the previous command, and git keeps a file.
  if (/\$_(?!\w)|\$\{[!#]?_(?!\w)|COMMIT_EDITMSG/.test(command)) return [];
  const seg = segments(tokens);
  const unsafe = tokens.some((t, i) => {
    if (REDEFINING_VALUE.test(t) || (seg.starts[i] === i && REDEFINES.has(t))) return true;
    // A program or a payload built at run time can print the message again (`$(git log -1 --format=%b)`).
    if (seg.starts[i] === i && i < seg.ends[i] && tokens[programIndex(tokens, i, seg.ends[i])][0] === "$") return true;
    const found = payloadOf(tokens, i, seg);
    return Boolean(found && (found.stdin || found.payloads.some((p) => /[$`]/.test(p))));
  });
  if (unsafe || gitInvocations(tokens).some(({ sub }) => sub === "config")) return [];
  return st.messages.filter(({ at, next }) => tokens[at - 1] !== "|" && staysText(tokens, next)).flatMap((m) => m.bodies);
}

/** The tokens of a script with every HEREDOC token replaced by the commands of its body. */
function withHeredocs(tokens: string[], heredocs: HeredocBody[], text: Set<number>): string[] {
  const out: string[] = [];
  for (const token of tokens) {
    if (token[0] !== HEREDOC) { out.push(token); continue; }
    const id = Number(token.slice(1));
    const { commands, data } = heredocs[id];
    append(out, withHeredocs(text.has(id) && data ? data : commands, heredocs, text));
  }
  return out;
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
  return m ? commandText(m[1]) : null;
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

export interface GitInvocation {
  sub: string;
  args: string[];
  config: string[];
  /** Index of the program word in the tokens. */
  at: number;
  /** The directories its `-C` options move to, in order. */
  dirs: string[];
  /** The value of `--git-dir`, or null. */
  gitDir: string | null;
  /** False when a global option may keep the subcommand from running. */
  runs: boolean;
}

/** What the global options in [from, to) say about where git runs. */
function gitPlace(tokens: string[], from: number, to: number): Pick<GitInvocation, "dirs" | "gitDir" | "runs"> {
  const dirs: string[] = [];
  let gitDir: string | null = null;
  let runs = true;
  for (let j = from; j < to; j++) {
    const opt = tokens[j];
    if (opt === "-C" && j + 1 < to) dirs.push(tokens[j + 1]);
    else if (opt === "--git-dir" && j + 1 < to) gitDir = tokens[j + 1];
    else if (opt.startsWith("--git-dir=")) gitDir = opt.slice("--git-dir=".length);
    if (GIT_VALUE_FLAGS.has(opt)) j += 1;
    else if (!RUNS_SUBCOMMAND.test(opt)) runs = false;
  }
  return { dirs, gitDir, runs };
}

/** Every git invocation in a command, with global options stripped. */
export function gitInvocations(tokens: string[]): GitInvocation[] {
  const found: GitInvocation[] = [];
  let i = 0;
  while (i < tokens.length) {
    if (!isProgram(tokens[i], "git")) {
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
    found.push({ sub, args, config, at: i, ...gitPlace(tokens, i + 1, j) });
    i = k;
  }
  return found;
}

/** The values of an option: `--exec cmd`, `--exec=cmd`, `-x cmd`, `-xcmd`, or last in a group (`-yx cmd`). */
function optionValues(args: string[], letter: string, long: string): string[] {
  const out: string[] = [];
  const short = new RegExp(`^-[A-Za-z]*?${letter}([\\s\\S]*)$`);
  args.forEach((a, j) => {
    const glued = a.startsWith("--") ? null : short.exec(a);
    if (glued) out.push(glued[1] || (args[j + 1] ?? ""));
    else if (longOpt(a, long)) out.push(a.includes("=") ? a.slice(a.indexOf("=") + 1) : args[j + 1] ?? "");
  });
  return out;
}

/** The text git runs for a value that names a command: a leading `!` only says that it is one. */
const commandText = (value: string): string => value.replace(/^\s*!/, "");

/**
 * Commands git itself runs from its arguments: `rebase --exec`, `difftool --extcmd`, the filters of
 * `filter-branch`, `submodule foreach`, `bisect run`, and the values that `config` stores.
 */
function gitPayloads(sub: string, args: string[]): string[] {
  if (sub === "rebase") return optionValues(args, "x", "--exec");
  if (sub === "difftool") return optionValues(args, "x", "--extcmd");
  if (sub === "filter-branch") return args.filter((_, j) => j > 0 && /^--(\w+-filter|setup)$/.test(args[j - 1]));
  // Any key can name a command (core.pager, credential.helper, diff.*.command): read every value of words.
  if (sub === "config") return args.filter(multiWord).map(commandText);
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
const PUSH_VALUE_FLAGS = new Set(["-o", "--push-option", "--repo", "--receive-pack", "--exec", "--remote"]);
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
  const push = pushArgs(sub, args);
  if (push) {
    // A + refspec forces the update (`+main`, `HEAD:+main`); a bare -f, --force or + overrides a lease.
    const forcedRefspec = push.some((a) => !a.startsWith("-") && /(^|:)\+[^+]/.test(a));
    if (shortFlagHas(push, "f") || hasLong(push, "--force") || forcedRefspec) {
      return "force push rewrites remote history";
    }
    if (hasLong(push, "--mirror")) return "git push --mirror overwrites and deletes remote refs";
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

/** The arguments of a command that pushes, as `git push` takes them; null for any other command. */
function pushArgs(sub: string, args: string[]): string[] | null {
  if (sub === "push") return args;
  // Without refs, or with refs from standard input, send-pack updates every branch both sides have.
  if (sub === "send-pack") return args.includes("--stdin") || !pushRefspecs(args).length ? [...args, "--all"] : args;
  if (sub !== "subtree") return null;
  const takesNext = (a: string): boolean => /^-[Pbm]$/.test(a)
    || (!a.includes("=") && ["--prefix", "--branch", "--message", "--annotate", "--onto"].some((full) => longOpt(a, full)));
  const rest = args.filter((_, j) => j === 0 || !takesNext(args[j - 1])).filter((a) => !a.startsWith("-"));
  const at = rest.indexOf("push");
  return at < 0 ? null : rest.slice(at + 1);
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
  const push = pushArgs(sub, args);
  if (push) return protectedPush(push, branch);
  return sub === "commit" && GIT_PROTECTED.has(branch) ? `direct commit to the protected branch ${branch}; use a feature branch` : null;
}

// --- Branch and directory tracking -------------------------------------------------------------
// story: BUG-2026-12-21-guard-branch-switch-in-command
// story: BUG-2026-12-21-guard-directory-change-forms
// The protected rules judge a commit or push on the branch it runs on. Walk follows a script command
// by command with every state the shell can be in: a switch or `cd` that can fail leaves both states
// behind `;`, only the new one behind `&&`. A commit or push blocks when any of them is protected or
// cannot be read. A directory belongs to its shell (a subshell, a pipeline part and a background list
// restore it), the checked-out branch belongs to the repository and stays switched.

/** Where a shell stands: `cd` steps from the session's directory, `cd -`, the pushd stack, GIT_DIR. */
interface Place {
  dirs: string[];
  prev: string[] | null;
  stack: string[][];
  gitDir: string | null;
}
/** The branch a switch in this command left a repository on (null: unreadable), and the one before. */
interface Head {
  name: string | null;
  prev?: string | null;
}
interface ShellState extends Place {
  heads: Record<string, Head>;
  /** Branches created by this command. */
  made: string[];
  /** The places to return to when the open subshells and groups end. */
  saved: Place[];
}
/** The states after a command that succeeded, and after one that failed. */
interface Outcome {
  ok: ShellState[];
  fail: ShellState[];
}
interface Frame {
  kind: string;
  /** Every state seen inside, the entry included. */
  seen: ShellState[];
  before: Outcome;
  skip: Outcome;
  negate: boolean;
  piped: boolean;
  /** A function body: it may never run. */
  maybe: boolean;
  level: number;
  pattern: boolean;
  depth: number;
  first: boolean;
}
/** What a checkout, switch or branch -m does: `sure` when its success proves the switch. */
interface HeadMove {
  name: string | null;
  sure: boolean;
  previous?: boolean;
  created?: boolean;
  renames?: boolean;
  from?: string;
}
export interface Repos {
  /** The git directory and branch reached from the session by `cd` steps and an optional GIT_DIR. */
  at: (dirs: string[], gitDir: string | null) => { id: string; branch: string } | undefined;
  isDir: (dirs: string[]) => boolean;
  top: (dirs: string[]) => string | undefined;
  /** True when `name` is a branch, a tag or a remote branch, so a checkout of it is no path checkout. */
  knows: (id: string, name: string) => boolean;
  previous: (id: string) => string | null;
}

const MAX_STATES = 64;
const MAX_VISITED = 2000;
const MAX_WALK_STEPS = 1e6;
const TOO_MANY = "too many branch switches and directory changes to follow";
// Subcommands the protected rules judge.
const PROTECTED_SUBS = new Set(["commit", "push", "send-pack", "subtree"]);
const CHAINS = new Set(["&&", "||", "|"]);
const OPENERS = new Set(["{", "if", "while", "until", "for", "select", "case"]);
const MIDDLES = new Set(["then", "else", "elif", "do"]);
const CLOSERS = new Map<string, string[]>([
  ["}", ["{"]], ["fi", ["if"]], ["done", ["while", "until", "for", "select"]], ["esac", ["case"]],
]);
// Frames that only their own token closes, whatever keywords stand inside (a heredoc body is prose).
const BOUNDARIES = new Set(["(", "subst", "bg"]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
// Words that run the next word as a command without a change of their own.
const TRANSPARENT = new Set(["command", "time", "rtk", "nohup", "sudo", "env"]);
const EXPORTERS = new Set(["export", "declare", "typeset", "readonly", "local"]);
// A path or branch name with one of these is built at run time.
const RUN_TIME = /[$`*?[]/;
const UNREADABLE_DIR = "$";
const UNREADABLE = "the branch this commit or push runs on cannot be read; use a literal directory and branch name";
const CHAIN_HINT = " (a switch or cd that fails leaves the command there: chain it with &&)";
// Global options that leave the subcommand running (`git --version checkout x` prints the version).
const RUNS_SUBCOMMAND = /^(-[Pp]|--paginate|--no-pager|--no-optional-locks|--no-replace-objects|--no-advice|--literal-pathspecs|--(git-dir|work-tree|namespace|config-env|exec-path|attr-source)=[^]*|-c[^]+)$/;

/** The states of all lists without duplicates. */
function union(...lists: ShellState[][]): ShellState[] {
  const all = new Map<string, ShellState>();
  for (const list of lists) for (const s of list) all.set(JSON.stringify(s), s);
  return [...all.values()];
}

/** Starts a subshell or a group: remembers where each state stands. */
function enter(states: ShellState[]): ShellState[] {
  return states.map((s) => ({ ...s, saved: [...s.saved, { dirs: s.dirs, prev: s.prev, stack: s.stack, gitDir: s.gitDir }] }));
}

/** Ends everything opened above `level`; `restore` returns to the place remembered there. */
function leave(states: ShellState[], level: number, restore: boolean): ShellState[] {
  return union(states.map((s) => ({ ...s, ...(restore ? s.saved[level] : {}), saved: s.saved.slice(0, level) })));
}

/** A branch name as far as it can be read: null when it may be a protected one. */
function readableName(word: string): string | null {
  const at = word.search(RUN_TIME);
  if (at < 0) return word;
  return [...GIT_PROTECTED].some((name) => name.startsWith(word.slice(0, at))) ? null : word;
}

const NEUTRAL_SWITCH = ["--quiet", "--progress", "--no-progress", "--merge", "--guess", "--no-guess",
  "--ignore-other-worktrees", "--overwrite-ignore", "--no-overwrite-ignore", "--no-track", "--force",
  "--discard-changes", "--recurse-submodules", "--no-recurse-submodules"];
const PATH_CHECKOUT = ["--ours", "--theirs", "--patch", "--pathspec-from-file", "--pathspec-file-nul"];

interface SwitchWords {
  names: string[];
  create?: string;
  detach: boolean;
  track: boolean;
  unread: boolean;
  /** Help or a path checkout: the branch stays. */
  stays: boolean;
}

/** Reads one long option of checkout or switch; returns the index of its last word. */
function readSwitchLong(sub: string, args: string[], j: number, out: SwitchWords): number {
  const a = args[j];
  const value = a.includes("=") ? a.slice(a.indexOf("=") + 1) : undefined;
  const creates = sub === "switch" ? ["--create", "--force-create", "--orphan"] : ["--orphan"];
  if (longOpt(a, "--help") || (sub === "checkout" && PATH_CHECKOUT.some((o) => longOpt(a, o)))) out.stays = true;
  else if (creates.some((o) => longOpt(a, o))) out.create = value ?? args[j + 1];
  else if (longOpt(a, "--detach")) out.detach = true;
  else if (longOpt(a, "--track")) out.track = true;
  else if (!longOpt(a, "--conflict") && !NEUTRAL_SWITCH.some((o) => longOpt(a, o))) out.unread = true;
  const takesNext = value === undefined && [...creates, "--conflict"].some((o) => longOpt(a, o));
  return takesNext ? j + 1 : j;
}

/** Reads one group of short options of checkout or switch; returns the index of its last word. */
function readSwitchShort(sub: string, args: string[], j: number, out: SwitchWords): number {
  const letters = args[j].slice(1);
  for (let k = 0; k < letters.length; k++) {
    const c = letters[k];
    if ((sub === "switch" ? "cC" : "bB").includes(c)) {
      out.create = letters.slice(k + 1) || args[j + 1];
      return k + 1 < letters.length ? j : j + 1;
    }
    if (c === "h" || (sub === "checkout" && "p23".includes(c))) out.stays = true;
    else if (c === "d") out.detach = true;
    else if (c === "t") out.track = true;
    else if (!"qlmf".includes(c)) out.unread = true;
  }
  return j;
}

/** What `git checkout ARGS` or `git switch ARGS` does to the branch, or null when it stays. */
function switchMove(sub: string, args: string[]): HeadMove | null {
  const out: SwitchWords = { names: [], detach: false, track: false, unread: false, stays: false };
  let paths = 0;
  for (let j = 0; j < args.length; j++) {
    if (args[j] === "--") { paths = args.length - j - 1; break; }
    if (args[j] === "-" || !args[j].startsWith("-")) out.names.push(args[j]);
    else j = (args[j].startsWith("--") ? readSwitchLong : readSwitchShort)(sub, args, j, out);
  }
  if (out.stays) return null;
  if (out.unread) return { name: null, sure: false };
  if (out.create !== undefined) return { name: readableName(out.create), sure: true, created: true };
  if (paths > 0) return sub === "checkout" ? null : { name: null, sure: false };
  if (out.detach) return { name: "HEAD", sure: true };
  const [name] = out.names;
  // Two words are a tree and a path; a glob is expanded to file names.
  if (out.names.length !== 1 || name === "HEAD" || name === "@") return null;
  if (sub === "checkout" && /[*?[]/.test(name)) return null;
  if (name === "-" || name === "@{-1}") return { name: null, sure: true, previous: true };
  if (name.includes("@{")) return { name: null, sure: false };
  if (out.track) return { name: readableName(name.replace(/^(refs\/)?(remotes\/)?[^/]+\//, "")), sure: true };
  return { name: readableName(name), sure: sub === "switch" };
}

/** What a git command does to the checked-out branch, or null when it stays. */
function headMove(sub: string, args: string[]): HeadMove | null {
  if (sub === "checkout" || sub === "switch") return switchMove(sub, args);
  const renames = shortFlagHas(args, "m") || shortFlagHas(args, "M") || hasLong(args, "--move");
  if (sub !== "branch" || !renames || shortFlagHas(args, "h") || hasLong(args, "--help")) return null;
  const names = args.filter((a) => !a.startsWith("-"));
  if (names.length === 0 || names.length > 2) return null;
  const move = { name: readableName(names[names.length - 1]), sure: true, created: true, renames: true };
  if (names.length === 1) return move;
  return RUN_TIME.test(names[0]) ? { ...move, sure: false } : { ...move, from: names[0] };
}

/** `state` moved by one more `cd` step. */
function goTo(state: ShellState, target: string): ShellState {
  const dir = target.replace(/^\$(HOME|\{HOME\})(?=$|\/)/, "~");
  const last = state.dirs[state.dirs.length - 1];
  let dirs = [...state.dirs, dir];
  if (/^[/~]/.test(dir)) dirs = [dir];
  // Plain steps are joined, so that `cd sub && cd ..` is where it started.
  else if (last !== undefined && !/^~/.test(last) && !RUN_TIME.test(last + dir)) {
    dirs = [...state.dirs.slice(0, -1), normalize(`${last}/${dir}`)].filter((d) => d !== ".");
  }
  return { ...state, prev: state.dirs, dirs };
}

/** The state after `pushd ARGS` or `popd ARGS`. */
function stackMove(name: string, args: string[], s: ShellState): ShellState {
  const words = args.filter((a) => a !== "--" && a !== "-n");
  const stays = args.includes("-n");
  if (words.some((a) => /^[+-]\d+$/.test(a))) return { ...s, prev: s.dirs, dirs: [UNREADABLE_DIR], stack: [] };
  if (name === "pushd" && words.length) {
    if (stays) return { ...s, stack: [goTo(s, words[0]).dirs, ...s.stack] };
    return { ...goTo(s, words[0]), stack: [s.dirs, ...s.stack] };
  }
  // The shell may have started with a stack this command does not show.
  const [top = [UNREADABLE_DIR], ...rest] = s.stack;
  if (stays) return name === "popd" ? { ...s, stack: rest } : s;
  return { ...s, prev: s.dirs, dirs: top, stack: name === "pushd" ? [s.dirs, ...rest] : rest };
}

/** The state after `cd ARGS`. */
function cdMove(args: string[], s: ShellState): ShellState {
  let k = 0;
  while (/^-[LPe@]+$/.test(args[k] ?? "")) k += 1;
  if (args[k] === "--") k += 1;
  const rest = args.slice(k);
  if (rest.length === 0) return goTo(s, "~");
  if (rest.length > 1) return goTo(s, UNREADABLE_DIR);
  return rest[0] === "-" ? { ...s, prev: s.dirs, dirs: s.prev ?? [UNREADABLE_DIR] } : goTo(s, rest[0]);
}

/** Judges the commits and pushes of one command line; shared by the walks of its payloads. */
class BranchTracker {
  branch: string;
  repos: Repos | undefined;
  reason: string | null = null;
  /** The commits and pushes that were judged where they run. */
  judged = new Set<string>();
  visited = new Map<string, ShellState>();
  /** The rest of the text was read as case patterns: what it does is unknown. */
  lost = false;
  steps = 0;
  places = new Map<string, { id: string; branch: string } | undefined>();
  scripts = new Map<string, string[]>();

  constructor(branch: string, repos: Repos | undefined) {
    this.branch = branch;
    this.repos = repos;
  }

  tick(): void {
    this.steps += 1;
    if (this.steps > MAX_WALK_STEPS) this.reason ??= TOO_MANY;
  }

  visit(states: ShellState[]): void {
    for (const s of states) this.visited.set(JSON.stringify(s), s);
    if (states.length > MAX_STATES || this.visited.size > MAX_VISITED) this.reason ??= TOO_MANY;
  }

  read(text: string): string[] {
    const tokens = this.scripts.get(text) ?? tokenizeArgs(text);
    this.scripts.set(text, tokens);
    return tokens;
  }

  /** The repository git works on for `inv` in state `s`: its key in `heads`, and the branch on disk. */
  locate(s: ShellState, inv: GitInvocation): { id: string; branch: string | null } {
    const dirs = [...s.dirs, ...inv.dirs];
    const gitDir = inv.gitDir ?? s.gitDir;
    const here = dirs.length === 0 && gitDir === null;
    if (here && Object.keys(s.heads).length === 0 && !headMove(inv.sub, inv.args)) return { id: "", branch: this.branch };
    const key = JSON.stringify([dirs, gitDir]);
    if (!this.places.has(key)) this.places.set(key, this.repos?.at(dirs, gitDir));
    const repo = this.places.get(key);
    return { id: repo?.id ?? `?${key}`, branch: here ? this.branch : repo?.branch ?? null };
  }

  /** The branch `inv` runs on in state `s`; null when it cannot be read. */
  branchAt(s: ShellState, inv: GitInvocation): string | null {
    const { id, branch } = this.locate(s, inv);
    // A repository that could not be read may be this one: a switch to main there counts here.
    const same = ([other, { name }]: [string, Head]): boolean => other !== id && other.startsWith("?") && (name === null || GIT_PROTECTED.has(name));
    if (Object.entries(s.heads).some(same)) return null;
    return id in s.heads ? s.heads[id].name : branch;
  }

  judge(states: ShellState[], inv: GitInvocation): void {
    this.judged.add(JSON.stringify([inv.sub, inv.args]));
    for (const s of states) {
      const name = this.lost ? null : this.branchAt(s, inv);
      const reason = protectedReason(inv.sub, inv.args, name ?? "main");
      if (!reason) continue;
      this.reason ??= name === null ? UNREADABLE : reason + (states.length > 1 ? CHAIN_HINT : "");
      return;
    }
  }

  /** The states `move` leads to from `s` when the command succeeds. */
  move(s: ShellState, inv: GitInvocation, move: HeadMove): ShellState[] {
    const { id, branch } = this.locate(s, inv);
    const head: Head | undefined = s.heads[id];
    const now = head ? head.name : branch;
    if (move.from !== undefined && now !== null && now !== move.from) return [s];
    const before = head?.prev !== undefined ? head.prev : this.repos?.previous(id) ?? null;
    const name = move.previous ? before : move.name;
    const next: ShellState = {
      ...s,
      heads: { ...s.heads, [id]: move.renames ? { ...head, name } : { name, prev: now } },
      made: move.created && name !== null && !s.made.includes(name) ? [...s.made, name] : s.made,
    };
    // `git checkout X` also restores a path X, and stays on the branch.
    const known = move.sure || (name !== null && (s.made.includes(name) || Boolean(this.repos?.knows(id, name))));
    return known ? [next] : [next, s];
  }
}

const sameOutcome = (states: ShellState[]): Outcome => ({ ok: states, fail: states });
const nothing = (): Outcome => ({ ok: [], fail: [] });

/** Follows one list of tokens (a command line or a payload) through the states of its shell. */
class Walk {
  tracker: BranchTracker;
  tokens: string[];
  seg: Segments;
  depth: number;
  /** The states after the last command. */
  now: Outcome;
  /** The states that skipped the current pipeline (`a && b` when a failed). */
  skip: Outcome = nothing();
  frames: Frame[] = [];
  /** The operator before the next command; null inside the words of one. */
  op: string | null = ";";
  negate = false;
  /** The next group is a function body. */
  maybe = false;
  level: number;

  constructor(tracker: BranchTracker, tokens: string[], states: ShellState[], depth: number) {
    this.tracker = tracker;
    this.tokens = tokens;
    this.seg = segments(tokens);
    this.depth = depth;
    this.now = { ok: states, fail: [] };
    this.level = states[0]?.saved.length ?? 0;
  }

  run(): Outcome {
    let i = 0;
    while (i < this.tokens.length && !this.tracker.reason) {
      this.tracker.tick();
      i = this.step(i);
    }
    if (this.frames.some((f) => f.pattern)) this.tracker.lost = true;
    if (this.frames.length) {
      const all = this.frames.reduce((states, f) => union(states, leave(f.seen, this.level, false)), this.everything(this.level));
      this.now = sameOutcome(all);
    }
    return this.now;
  }

  /** Every state after the last command, with what was opened above `level` closed. */
  everything(level?: number): ShellState[] {
    const all = union(this.now.ok, this.now.fail);
    return level === undefined ? all : leave(all, level, false);
  }

  top(): Frame | undefined {
    return this.frames[this.frames.length - 1];
  }

  /** Handles the token at `i`; returns the index of the next one to handle. */
  step(i: number): number {
    const t = this.tokens[i];
    const top = this.top();
    if (top?.pattern) return this.patternStep(i, top);
    if (!SEPARATORS.has(t)) return this.segment(i);
    if (t === SUBSTITUTION) { this.openInline(); return i + 2; }
    if (t === "(") {
      if (this.op === null) this.openInline(this.tokens[i + 1] === ")"); else this.open("(", i);
      return i + 1;
    }
    if (t === ")") { this.closeParenthesis(i); return i + 1; }
    if (t === ";" && top?.kind === "case" && /^[;&]$/.test(this.tokens[i + 1] ?? "")) {
      this.nextPattern(top);
      return i + 2 + Number(this.tokens[i + 2] === "&");
    }
    if (t === "&" && top?.kind === "bg") this.closeBackground();
    // A newline after an operator continues the list.
    if (t !== "\n" || !CHAINS.has(this.op ?? "")) this.op = t;
    return i + 1;
  }

  /** Reads the patterns of a case up to their `)`. */
  patternStep(i: number, frame: Frame): number {
    const t = this.tokens[i];
    if (t === "esac" && frame.first) { frame.pattern = false; return this.segment(i); }
    if (t === "(" && !frame.first) frame.depth += 1;
    if (t === ")" && frame.depth-- === 0) {
      frame.pattern = false;
      frame.depth = 0;
      this.now = { ok: union(frame.seen, this.now.ok, this.now.fail), fail: [] };
      this.op = ";";
    }
    frame.first = frame.first && t === "\n";
    return i + 1;
  }

  nextPattern(frame: Frame): void {
    frame.seen = union(frame.seen, this.everything());
    frame.pattern = true;
    frame.first = true;
  }

  /** The operator after the command that ends before `i`, its substitutions skipped. */
  operatorAfter(i: number): string {
    let k = i;
    while (this.tokens[k] === SUBSTITUTION) {
      let depth = 0;
      do {
        k += 1;
        if (this.tokens[k] === "(") depth += 1;
        if (this.tokens[k] === ")") depth -= 1;
      } while (depth > 0 && k < this.tokens.length);
      k += 1;
    }
    return this.tokens[k] ?? "\n";
  }

  /** True when the list that starts at `k` ends with `&`: it runs in a subshell of its own. */
  endsInBackground(k: number): boolean {
    let depth = 0;
    let leads = true;
    for (let i = k; i < this.tokens.length; i++) {
      this.tracker.tick();
      const t = this.tokens[i];
      if (t === "(" || (leads && OPENERS.has(t))) depth += 1;
      else if (t === ")" || (leads && CLOSERS.has(t))) depth -= 1;
      if (depth < 0) return false;
      if (depth === 0 && t === "&") return true;
      if (depth === 0 && (t === ";" || (t === "\n" && !CHAINS.has(this.tokens[i - 1])))) return false;
      leads = SEPARATORS.has(t) || MIDDLES.has(t) || (leads && OPENERS.has(t));
    }
    return false;
  }

  /** The states in which the next command runs; `skip` keeps the others. */
  begin(): ShellState[] {
    const { ok, fail } = this.now;
    if (this.op === "&&") this.skip = { ok: [], fail };
    else if (this.op === "||") this.skip = { ok, fail: [] };
    else if (this.op !== "|") this.skip = nothing();
    const input = this.op === "&&" ? ok : this.op === "||" ? fail : union(ok, fail);
    // No state left means a command the walk takes for unreachable: judge it all the same.
    return input.length ? input : union(ok, fail);
  }

  /** Records the outcome of a command or group that `next` follows. */
  end(outcome: Outcome, next: string): void {
    let { ok, fail } = outcome;
    if (next !== "|") {
      if (this.negate) [ok, fail] = [fail, ok];
      this.negate = false;
      ok = union(ok, this.skip.ok);
      fail = union(fail, this.skip.fail);
    }
    this.now = { ok, fail };
    this.op = null;
    const all = union(ok, fail);
    const top = this.top();
    if (top) top.seen = union(top.seen, all);
    this.tracker.visit(all);
  }

  push(kind: string, input: ShellState[]): void {
    const seen = enter(input);
    this.frames.push({
      kind, seen, before: this.now, skip: this.skip, negate: this.negate, piped: this.op === "|",
      maybe: this.maybe, level: seen[0].saved.length - 1, pattern: false, depth: 0, first: true,
    });
    this.now = { ok: seen, fail: [] };
    this.skip = nothing();
    this.negate = false;
    this.maybe = false;
    this.op = ";";
  }

  /** At the start of a list that ends with `&`: opens its subshell. */
  startList(k: number): void {
    if (this.op === null || CHAINS.has(this.op) || !this.endsInBackground(k)) return;
    this.push("bg", union(this.now.ok, this.now.fail));
  }

  open(kind: string, k: number): void {
    this.startList(k);
    this.push(kind, this.begin());
  }

  /** A substitution, or parentheses inside a command (an array, a function header, a pattern). */
  openInline(functionHeader = false): void {
    this.push("subst", union(this.now.ok, this.now.fail));
    for (const frame of this.frames.slice(-1)) frame.maybe = functionHeader;
  }

  /** Pops the frames down to index `at`; returns it, with every state of the frames above it. */
  popTo(at: number): { frame: Frame; inner: ShellState[] } {
    const popped = this.frames.splice(at);
    const { level } = popped[0];
    const inner = popped.slice(1).map((f) => leave(f.seen, level + 1, false));
    return { frame: popped[0], inner: union(...inner) };
  }

  /** Index of the innermost open frame of one of `kinds`; other frames in between may be prose. */
  find(kinds: string[], crosses: boolean): number {
    for (let k = this.frames.length - 1; k >= 0; k--) {
      if (kinds.includes(this.frames[k].kind)) return k;
      if (!crosses && BOUNDARIES.has(this.frames[k].kind)) return -1;
    }
    return -1;
  }

  /** Ends a subshell or a group: its outcome goes on as the outcome of one command. */
  close(at: number, next: string, subshell: boolean): void {
    const { frame, inner } = this.popTo(at);
    const { level } = frame;
    let { ok, fail } = { ok: leave(this.now.ok, level + 1, false), fail: leave(this.now.fail, level + 1, false) };
    const branches = frame.kind !== "{" && frame.kind !== "(";
    if (branches || frame.maybe || inner.length) ok = fail = union(frame.seen, inner, ok, fail);
    const restore = subshell || frame.piped || next === "|";
    this.skip = frame.skip;
    this.negate = frame.negate;
    this.end({ ok: leave(ok, level, restore), fail: leave(fail, level, restore) }, next);
  }

  closeParenthesis(i: number): void {
    const at = this.find(["(", "subst"], true);
    if (at < 0) { this.op = ";"; return; }
    if (this.frames[at].kind === "(") { this.close(at, this.operatorAfter(i + 1), true); return; }
    // The command around a substitution keeps its outcome; a branch switched inside is added to it.
    const { frame, inner } = this.popTo(at);
    const states = leave(union(this.everything(frame.level + 1), inner), frame.level, true);
    const known = new Set(union(frame.before.ok, frame.before.fail).map((s) => JSON.stringify(s)));
    const added = states.filter((s) => !known.has(JSON.stringify(s)));
    this.now = { ok: union(frame.before.ok, added), fail: union(frame.before.fail, added) };
    this.skip = frame.skip;
    this.negate = frame.negate;
    this.maybe = frame.maybe;
    this.op = null;
  }

  /** `list &`: the next command runs before, during or after it. */
  closeBackground(): void {
    const { frame } = this.popTo(this.frames.length - 1);
    this.now = { ok: leave(union(frame.seen, this.now.ok, this.now.fail), frame.level, true), fail: [] };
    this.skip = nothing();
  }

  /** Handles the command that starts at `i`; returns the index of the operator after it. */
  segment(i: number): number {
    const end = this.seg.ends[i];
    let after = Math.max(end, i);
    while (isRedirect(this.tokens[after])) after += 1;
    const next = this.operatorAfter(after);
    const k = this.keywords(i, end, next);
    if (k < end) this.command(k, end, next);
    return after;
  }

  /** Consumes the shell keywords at `i`; returns the index of the command after them, or `end`. */
  keywords(i: number, end: number, next: string): number {
    for (let k = i; k < end; k++) {
      const w = this.tokens[k];
      if (w === "!") this.negate = !this.negate;
      else if (w === "function") { this.maybe = true; k += 1; }
      else if (MIDDLES.has(w)) this.middle(w);
      else if (this.find(CLOSERS.get(w) ?? [], false) >= 0) {
        this.close(this.find(CLOSERS.get(w) ?? [], false), next, false);
        return end;
      } else if (w === "case" && this.tokens[k + 2] === "in" && k + 2 < end) {
        this.open(w, k);
        for (const frame of this.frames.slice(-1)) Object.assign(frame, { pattern: true, first: k + 3 >= end });
        return end;
      } else if (OPENERS.has(w) && w !== "case") {
        this.open(w, k);
        if (w === "for" || w === "select") return end;
      } else if (w !== "time") return k;
      else if (this.tokens[k + 1] === "-p") k += 1;
    }
    return end;
  }

  /** `then` runs after a condition that held; `do`, `else` and `elif` in any state seen so far. */
  middle(word: string): void {
    const top = this.top();
    const { ok } = this.now;
    if (word !== "then" || !ok.length) this.now = { ok: union(this.everything(), top && !BOUNDARIES.has(top.kind) ? top.seen : []), fail: [] };
    else this.now = { ok, fail: [] };
    this.op = ";";
  }

  /** Runs the simple command in [k, end). */
  command(k: number, end: number, next: string): void {
    this.maybe = false;
    this.startList(k);
    const piped = this.op === "|" || next === "|";
    const input = this.begin();
    if (!piped && this.exits(k, end)) {
      this.end(nothing(), next);
      if (!this.now.ok.length && !this.now.fail.length) this.now = sameOutcome(input);
      return;
    }
    if (!piped) { this.end(this.simple(k, end, input), next); return; }
    const level = input[0].saved.length;
    const { ok, fail } = this.simple(k, end, enter(input));
    this.end({ ok: leave(ok, level, true), fail: leave(fail, level, true) }, next);
  }

  /** `exit` of the command line itself: the states that reach it run nothing more. */
  exits(k: number, end: number): boolean {
    if (this.depth < MAX_PAYLOAD_DEPTH || this.frames.length || this.tokens[k] !== "exit") return false;
    return end === k + 1 || (end === k + 2 && /^\d+$/.test(this.tokens[k + 1]));
  }

  /** The outcome of the words in [k, end): a builtin, then the payloads and git commands in them. */
  simple(k: number, end: number, input: ShellState[]): Outcome {
    let at = k;
    while (at < end && ASSIGNMENT.test(this.tokens[at])) at += 1;
    let out = this.builtin(at, end, this.tokens.slice(k, at), input);
    for (let i = k; i < end; i++) out = this.payloads(i, at, input, out);
    return this.gitCommands(k, at, end, input, out);
  }

  builtin(at: number, end: number, assigned: string[], input: ShellState[]): Outcome {
    let p = at;
    while (p < end && /^(builtin|command)$/.test(this.tokens[p])) {
      p += 1;
      while (p < end && /^(-p|--)$/.test(this.tokens[p])) p += 1;
    }
    const name = this.tokens[p];
    const args = this.tokens.slice(p + 1, end);
    if (p < end && (name === "cd" || name === "chdir")) return this.directory(input, (s) => cdMove(this.topLevel(args, end, s), s), name === "chdir");
    if (p < end && (name === "pushd" || name === "popd")) return this.directory(input, (s) => stackMove(name, args, s), false);
    if (p < end && name === "unset" && args.includes("GIT_DIR")) return sameOutcome(union(input, input.map((s) => ({ ...s, gitDir: null }))));
    const sets = at === end ? assigned : EXPORTERS.has(name) ? args : [];
    const gitDir = assignedGitDir(sets);
    if (gitDir === null) return sameOutcome(input);
    // Without export the assignment counts only when GIT_DIR was exported before.
    const moved = input.map((s) => ({ ...s, gitDir }));
    return at === end ? sameOutcome(union(moved, input)) : { ok: moved, fail: input };
  }

  /** `cd "$(git rev-parse --show-toplevel)"` goes to the top of the repository it stands in. */
  topLevel(args: string[], end: number, s: ShellState): string[] {
    let k = end;
    while (isRedirect(this.tokens[k])) k += 1;
    const text = this.tokens.slice(k, k + 8).filter((t) => !isRedirect(t)).join(" ");
    if (args.length !== 1 || args[0] !== "$()" || !text.startsWith(`${SUBSTITUTION} ( git rev-parse --show-toplevel )`)) return args;
    const top = s.gitDir === null && !s.dirs.some((d) => RUN_TIME.test(d)) ? this.tracker.repos?.top(s.dirs) : undefined;
    return top === undefined ? args : [top];
  }

  /** A directory change succeeds for sure when the directory exists. */
  directory(input: ShellState[], move: (s: ShellState) => ShellState, mayBeMissing: boolean): Outcome {
    const out = nothing();
    for (const s of input) {
      const moved = move(s);
      out.ok.push(moved);
      if (mayBeMissing || !this.tracker.repos?.isDir(moved.dirs)) out.fail.push(s);
    }
    return { ok: union(out.ok), fail: union(out.fail) };
  }

  /** The outcome with the payloads that start at token `i` run; `at` is the program of the command. */
  payloads(i: number, at: number, input: ShellState[], out: Outcome): Outcome {
    const text = assignedText(this.tokens[i]);
    const found = payloadOf(this.tokens, i, this.seg);
    const scripts = [...(text === null ? [] : [text]), ...(found?.payloads ?? [])];
    // A shell reading a pipe or a redirect: every multi-word token of the line may be a command.
    if (found?.stdin) append(scripts, this.tokens.map((t) => (isRedirect(t) ? redirectTarget(t) : t)).filter(multiWord));
    const name = baseName(this.tokens[i]);
    const direct = i === at && (name === "eval" || (SHELLS.has(name) && /^-[elux]*c$/.test(this.tokens[i + 1] ?? "")));
    let result = out;
    for (const script of new Set(scripts)) {
      if (SEPARATORS.has(script)) continue;
      const ran = this.payload(script, input, name !== "eval" && !STDIN_SOURCES.has(name));
      const certain = direct && script !== text;
      result = certain ? ran : { ok: union(result.ok, ran.ok, ran.fail), fail: union(result.fail, ran.ok, ran.fail) };
    }
    return result;
  }

  /** The outcome of a script run by a command, in a shell of its own when `child`. */
  payload(script: string, input: ShellState[], child: boolean): Outcome {
    if (this.depth === 0) {
      this.tracker.reason ??= "shell payloads nested too deep to read";
      return sameOutcome(input);
    }
    const level = input[0].saved.length;
    const { ok, fail } = new Walk(this.tracker, this.tracker.read(script), enter(input), this.depth - 1).run();
    return { ok: leave(ok, level, child), fail: leave(fail, level, child) };
  }

  /** Judges the commits and pushes in [k, end) and follows the branch switches. */
  gitCommands(k: number, at: number, end: number, input: ShellState[], before: Outcome): Outcome {
    let out = before;
    for (const found of gitInvocations(this.tokens.slice(k, end))) {
      const words = this.tokens.slice(k, k + found.at);
      const inv = { ...found, gitDir: found.gitDir ?? assignedGitDir(words) };
      if (PROTECTED_SUBS.has(inv.sub)) this.tracker.judge(input, inv);
      for (const script of gitPayloads(inv.sub, inv.args)) {
        const ran = this.payload(script, input, true);
        // `submodule foreach` runs in other repositories.
        if (inv.sub !== "submodule") out = { ok: union(out.ok, ran.ok, ran.fail), fail: union(out.fail, ran.ok, ran.fail) };
      }
      const move = headMove(inv.sub, inv.args);
      const direct = words.every((w) => ASSIGNMENT.test(w) || TRANSPARENT.has(w));
      if (!move || !(direct || WRAPPERS.has(baseName(this.tokens[at])))) continue;
      const moved = union(...input.map((s) => this.tracker.move(s, inv, move)));
      out = { ok: direct && inv.runs ? moved : union(out.ok, moved), fail: out.fail };
    }
    return out;
  }
}

/** The value of the last GIT_DIR assignment in `words`, or null. */
function assignedGitDir(words: string[]): string | null {
  const last = words.filter((w) => w.startsWith("GIT_DIR=")).pop();
  return last === undefined ? null : last.slice("GIT_DIR=".length);
}

/** Block reason for a commit or push that reaches a protected branch where it runs. */
function protectedCommandReason(command: string, tokens: string[], branch: string, repos: Repos | undefined): string | null {
  const invocations = gitInvocations(tokens);
  if (!invocations.some((inv) => PROTECTED_SUBS.has(inv.sub) || gitPayloads(inv.sub, inv.args).length)) return null;
  const tracker = new BranchTracker(branch, repos);
  const start: ShellState = { dirs: [], prev: null, stack: [], gitDir: null, heads: {}, made: [], saved: [] };
  tracker.visit([start]);
  new Walk(tracker, tokenizeArgs(command, true), [start], MAX_PAYLOAD_DEPTH).run();
  // A commit or push the walk did not reach is judged in every state it saw.
  for (const inv of invocations) {
    if (tracker.judged.has(JSON.stringify([inv.sub, inv.args]))) continue;
    tracker.judge([...tracker.visited.values()], inv);
  }
  return tracker.reason;
}

const GH_VALUE_FLAGS = new Set(["-R", "--repo", "--hostname"]);
const MERGE_ENDPOINT = /(^|\/)(pulls\/[^/\s]+\/merge|repos\/[^/\s]+\/[^/\s]+\/merges)$/;
const GRAPHQL_MERGE = /\b(mergePullRequest|mergeBranch|enablePullRequestAutoMerge|enqueuePullRequest)\b/;
/** True when some text holds a merge mutation, also behind the `\u` escapes of a JSON string. */
const mergesByGraphql = (texts: string[]): boolean => texts.some((text) => GRAPHQL_MERGE.test(
  text.replace(/\\+u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))));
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
  if (group === "api" && (args.some((a) => MERGE_ENDPOINT.test(apiPath(a))) || mergesByGraphql(args))) {
    return `merging through the GitHub API skips the risk tier and the CI lock; ${MERGE_HINT}`;
  }
  return null;
}

export interface GuardOptions {
  land?: boolean;
  /** The session's branch. */
  branch?: string;
  /** Reads the repositories a command moves to. */
  repos?: Repos;
}

/**
 * The verdict for a whole shell command, in the order of git-argv.js classify(): a reason to block,
 * or null. `land` allows the protected rules; `branch` is the current branch they judge.
 */
export function dangerousCommand(command: string, opts: GuardOptions = {}, depth = MAX_PAYLOAD_DEPTH): string | null {
  const tokens = expandPayloads(tokenizeArgs(command, depth === MAX_PAYLOAD_DEPTH));
  if (tokens.includes(TOO_DEEP) || depth === 0) return "shell payloads nested too deep to read";
  if (tokens.includes(UNSURE)) return "quotes that shells read differently; write the command without nested quotes";
  const envReason = envConfigReason(tokens);
  if (envReason) return envReason;
  for (const { sub, args, config } of gitInvocations(tokens)) {
    const reason = configReason(sub, config) ?? classifyGitInvocation(sub, args);
    if (reason) return reason;
    for (const payload of gitPayloads(sub, args)) {
      // protectedCommandReason() below judges the commits and pushes of these payloads.
      const inner = dangerousCommand(payload, { land: true }, depth - 1);
      if (inner) return inner;
    }
  }
  const moved = opts.land ? null : protectedCommandReason(command, tokens, opts.branch ?? "", opts.repos);
  if (moved) return moved;
  const gh = ghInvocations(tokens);
  for (const args of gh) {
    const reason = classifyGhInvocation(args);
    if (reason) return reason;
  }
  // A GraphQL document can reach gh api on standard input (`-F query=@-`, a heredoc, a pipe).
  if (gh.some((args) => ghPositionals(args)[0] === "api") && mergesByGraphql([command, ...tokens])) {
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

/** The output of a git command, or undefined when it fails. */
function gitOutput(args: string[]): string | undefined {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000 }).trim();
  } catch {
    return undefined;
  }
}

/** The repositories that `cd` steps from `cwd` reach. A path built at run time reaches none. Mirror git-argv.js. */
function repositories(cwd: string): Repos {
  const home = process.env.HOME || cwd;
  const expand = (d: string): string => d.replace(/^~(?=$|\/)/, home);
  const reach = (dirs: string[]): string | undefined => {
    if (dirs.some((d) => RUN_TIME.test(d))) return undefined;
    const dir = dirs.reduce((acc, d) => resolve(acc, expand(d)), cwd);
    return statSync(dir, { throwIfNoEntry: false })?.isDirectory() ? dir : undefined;
  };
  return {
    at: (dirs, gitDir) => {
      const dir = reach(dirs);
      if (dir === undefined || (gitDir !== null && RUN_TIME.test(gitDir))) return undefined;
      const place = ["-C", dir, ...(gitDir === null ? [] : [`--git-dir=${expand(gitDir)}`])];
      const id = gitOutput([...place, "rev-parse", "--absolute-git-dir"]);
      return id ? { id, branch: gitOutput([...place, "symbolic-ref", "-q", "--short", "HEAD"]) ?? "HEAD" } : undefined;
    },
    isDir: (dirs) => reach(dirs) !== undefined,
    top: (dirs) => {
      const dir = reach(dirs);
      return dir === undefined ? undefined : gitOutput(["-C", dir, "rev-parse", "--show-toplevel"]) || undefined;
    },
    knows: (id, name) => {
      const refs = gitOutput([`--git-dir=${id}`, "for-each-ref", "--format=%(refname)", `refs/heads/${name}`,
        `refs/tags/${name}`, `refs/remotes/*/${name}`]) ?? "";
      const remote = (ref: string): boolean => ref.startsWith("refs/remotes/") && ref.split("/").slice(3).join("/") === name;
      return refs.split("\n").some((ref) => ref === `refs/heads/${name}` || ref === `refs/tags/${name}` || remote(ref));
    },
    previous: (id) => gitOutput([`--git-dir=${id}`, "rev-parse", "--abbrev-ref", "@{-1}"]) || null,
  };
}

/** The options the tool_call handler passes to evaluateBashCall() for a session rooted at `root`. */
export function bashCallOptions(root: string): BashCallOptions {
  const hasRepo = inGitRepo(root);
  return {
    landMode: process.env.GIT_BIGPOWERS_LAND === "1",
    hasRepo,
    // `undefined` means "there is no repo here"; the guard then only judges the argv rules.
    sessionBranch: () => (hasRepo ? currentBranch(root) : undefined),
    repos: repositories(root),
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
  /** Reads the repositories a command moves to. */
  repos?: Repos;
}

/** Everything the tool_call handler decides, as a pure function (testable). */
export function evaluateBashCall(command: string, opts: BashCallOptions): string | null {
  // The protected rules judge the session's branch, or the repository a cd or git -C moves to, as the
  // shell hooks do (GIT_GUARD_BRANCH, GIT_GUARD_CWD).
  const branch = opts.hasRepo ? opts.sessionBranch() ?? "" : "";
  const gitReason = dangerousCommand(command, { land: opts.landMode, branch, repos: opts.repos });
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
  const message = quotedMessage(command);
  // `-m "$(cat <<'EOF'`: the message is the heredoc body, and git drops the blank lines before it.
  if (!message || !/^\$\(\s*cat\s+<</.test(message)) return message;
  const body = /-m\s+"\$\(\s*cat\s+<<-?[ \t]*[^\s|;&<>()]+[ \t]*\n([\s\S]*)/.exec(command);
  return body ? body[1].replace(/^\s+/, "") : message;
}

function quotedMessage(command: string): string | null {
  const dq = command.match(/-m\s+"([^"]+)"/);
  if (dq) return dq[1];
  const sq = command.match(/-m\s+'([^']+)'/);
  return sq ? sq[1] : null;
}

// ---------------------------------------------------------------------------
// Command gates (scripts/lib): the shell hooks run the same files, so there is no second rule table.
// ---------------------------------------------------------------------------

const packageRequire = createRequire(import.meta.url);

/** e86s03: the reason to block a commit that adds a secret, or that cannot be read. */
function secretBlock(command: string): string | null {
  return packageRequire("../scripts/lib/secret-scan.js").commandReason(command, process.cwd());
}

/** e86s04: a production deploy needs the user's yes. Without a dialog it is blocked with the approval route. */
async function deployBlock(command: string, ctx?: ExtensionContext): Promise<string | null> {
  const { deployRule, approvedByUser, denyReason, logDecision } = packageRequire("../scripts/lib/deploy-gate.js");
  const rule: string | null = deployRule(command);
  if (!rule) return null;
  let decision = approvedByUser() ? "approved" : "deny";
  if (decision === "deny" && ctx?.hasUI) {
    const yes = await ctx.ui.confirm("Production deploy", `${rule}: run it now?`);
    decision = yes ? "approved" : "declined";
  }
  logDecision({ rule, decision, harness: "omp", cwd: process.cwd() });
  return decision === "approved" ? null : denyReason(rule);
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

/**
 * FORK-013: per-machine guard opt-out. The guard used to be unconditional
 * in every repo pi-berszi runs in, including repos that never use
 * bigpowers. The guard now installs only when this flag file is absent.
 * pi-berszi owns the flag (its `guard` feature writes/removes it); the
 * flag is re-read on every factory run, so `/reload` applies a toggle.
 */
export function guardDisabledPath(): string {
  return join(getAgentDir(), "bigpowers-guard.disabled");
}

export function guardDisabled(): boolean {
  try {
    return existsSync(guardDisabledPath());
  } catch {
    return false;
  }
}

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

  // FORK-013: skip the guard handler entirely when the per-machine flag
  // file is present. Skills and the bigpowers_skill tool still load;
  // only the bash guard is disabled. Re-evaluated on every factory run.
  if (!guardDisabled()) {
    pi.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "bash") return;
    const { command } = event.input as { command?: unknown };
    if (!command) return;

    // The host may read a handler that throws as "allow": a command the guard cannot judge is blocked,
    // as the shell hooks block when their helper gives no verdict.
    try {
      if (typeof command !== "string") throw new TypeError("the command is not text");
      const verdict = evaluateBashCall(command, bashCallOptions(process.cwd()));
      const reason = verdict ?? secretBlock(command) ?? (await deployBlock(command, ctx));
      if (reason) return { block: true, reason };
    } catch {
      return { block: true, reason: "BLOCKED: the git guard gave no verdict on this command. Use a simpler command or ask the user." };
    }
  });
  }
}
