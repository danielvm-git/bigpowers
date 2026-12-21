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
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "ash"]);
const MAX_PAYLOAD_DEPTH = 3;

interface SplitState {
  tokens: string[];
  word: string | null; // null: no word in progress
  quote: '"' | "'" | "$'" | null;
}

function flushWord(st: SplitState): void {
  if (st.word !== null) st.tokens.push(st.word);
  st.word = null;
}

/** The operator starting at `i`: `&&` and `||` are two characters, everything else one. */
function readOperator(command: string, i: number): string {
  const pair = command.slice(i, i + 2);
  return pair === "&&" || pair === "||" ? pair : command[i];
}

const ANSI_ESCAPES: Record<string, string> = {
  n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", e: "\x1b", f: "\f", v: "\v",
};

/** One backslash escape inside $'...' starting after the backslash at `i`: [text, last index used]. */
function ansiEscape(command: string, i: number): [string, number] {
  const c = command[i + 1];
  if (c !== undefined && c in ANSI_ESCAPES) return [ANSI_ESCAPES[c], i + 1];
  const hex = c === "x" ? /^[0-9a-fA-F]{1,2}/.exec(command.slice(i + 2, i + 4)) : null;
  if (hex) return [String.fromCharCode(parseInt(hex[0], 16)), i + 1 + hex[0].length];
  const oct = /^[0-7]{1,3}/.exec(command.slice(i + 1, i + 4));
  if (oct) return [String.fromCharCode(parseInt(oct[0], 8)), i + oct[0].length];
  return c === undefined ? ["", i] : [c, i + 1];
}

/** Inside a quote. Returns the index of the last character consumed. */
function consumeQuoted(st: SplitState, command: string, i: number): number {
  const ch = command[i];
  const next = command[i + 1];
  if (ch === st.quote || (st.quote === "$'" && ch === "'")) {
    st.quote = null;
    return i;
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

/** Consume the character at `i`; returns the index of the last character consumed. */
function consumeChar(st: SplitState, command: string, i: number): number {
  const ch = command[i];
  if (st.quote) return consumeQuoted(st, command, i);
  if (ch === "\\") {
    const next = command[i + 1];
    if (next !== undefined && next !== "\n") st.word = (st.word ?? "") + next;
    return next === undefined ? i : i + 1;
  }
  if (ch === "$" && command[i + 1] === "'") {
    st.quote = "$'";
    st.word = st.word ?? "";
    return i + 1;
  }
  if (ch === '"' || ch === "'") {
    st.quote = ch;
    st.word = st.word ?? "";
    return i;
  }
  if (ch === "\n" || OPERATOR_CHARS.has(ch)) {
    flushWord(st);
    const op = readOperator(command, i);
    st.tokens.push(op);
    return i + op.length - 1;
  }
  if (/\s/.test(ch)) flushWord(st);
  else st.word = (st.word ?? "") + ch;
  return i;
}

/**
 * Quote-aware split. Unquoted operators and newlines are tokens of their own even when glued to a
 * word, so `git status;git push -f` is two commands (BUG-2026-12-20-guard-argv-bypass-separators).
 * A quoting error degrades to whitespace splitting, never to eval.
 */
export function tokenizeArgs(command: string): string[] {
  const st: SplitState = { tokens: [], word: null, quote: null };
  for (let i = 0; i < command.length; i++) i = consumeChar(st, command, i);
  flushWord(st);
  return st.tokens;
}

const baseName = (token: string): string => token.split("/").pop() ?? "";

/** Index of the `-c` payload of a shell invocation starting at `i`, skipping `--`; -1 if none. */
function shellPayloadIndex(tokens: string[], i: number): number {
  for (let j = i + 1; j < tokens.length && !SEPARATORS.has(tokens[j]); j++) {
    if (!/^-[A-Za-z]*c[A-Za-z]*$/.test(tokens[j])) continue;
    let k = j + 1;
    while (tokens[k] === "--") k += 1;
    return k < tokens.length ? k : -1;
  }
  return -1;
}

interface PayloadHit {
  payload?: string;
  piped?: boolean;
}

/** The payload token of `bash -c`, `eval` or `bash <<<`, or the pipe marker for `... | bash`. */
function payloadOf(tokens: string[], i: number): PayloadHit | null {
  const name = baseName(tokens[i]);
  if (name === "eval") return { payload: tokens[i + 1] };
  if (!SHELLS.has(name)) return null;
  const at = shellPayloadIndex(tokens, i);
  if (at >= 0) return { payload: tokens[at] };
  if (tokens[i + 1] === "<<<") return { payload: tokens[i + 2] };
  return { piped: tokens[i - 1] === "|" };
}

/** Tokens of the payloads of `bash -c "..."`, `eval "..."`, `bash <<< "..."` and `"..." | bash`, as further commands. */
export function expandPayloads(tokens: string[], depth = MAX_PAYLOAD_DEPTH): string[] {
  if (depth === 0) return tokens;
  const out = tokens.slice();
  const payloads: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const found = payloadOf(tokens, i);
    if (!found) continue;
    if (found.payload) payloads.push(found.payload);
    // A shell reading its commands from a pipe: every multi-word token before it may be a command.
    if (found.piped) payloads.push(...tokens.slice(0, i).filter((t) => /\s/.test(t)));
  }
  for (const payload of new Set(payloads)) {
    if (!SEPARATORS.has(payload)) out.push("\n", ...expandPayloads(tokenizeArgs(payload), depth - 1));
  }
  return out;
}

// Global options that consume the next token as their value.
const GIT_VALUE_FLAGS = new Set([
  "-C", "-c", "--exec-path", "--git-dir", "--work-tree", "--namespace",
  "--super-prefix", "--config-env",
]);

// Global options that stand alone.
const GIT_BARE_FLAGS = new Set([
  "-p", "--paginate", "--no-pager", "--bare", "--no-replace-objects",
  "--literal-pathspecs", "--glob-pathspecs", "--icase-pathspecs",
  "--no-optional-locks", "--version", "--help",
]);

function shortFlagHas(args: string[], letter: string): boolean {
  return args.some((a) => a.startsWith("-") && !a.startsWith("--") && a.slice(1).includes(letter));
}

/** Block reason for one normalized git invocation, or null. Mirror git-argv.js. */
export function classifyGitInvocation(sub: string, args: string[]): string | null {
  if (sub === "reset" && args.includes("--hard")) return "git reset --hard discards uncommitted work";
  if (sub === "clean" && (shortFlagHas(args, "f") || args.includes("--force"))) {
    return "git clean -f deletes untracked files";
  }
  if (sub === "branch") {
    const del = args.includes("--delete") || shortFlagHas(args, "d");
    const force = args.includes("--force") || shortFlagHas(args, "f");
    if (shortFlagHas(args, "D") || (del && force)) return "git branch -D deletes an unmerged branch";
  }
  if (sub === "checkout") {
    if (shortFlagHas(args, "f") || args.includes("--force")) return "git checkout -f discards local changes";
    if (args.includes(".")) return "git checkout . discards local changes";
  }
  if (sub === "restore" && (args.includes("--worktree") || shortFlagHas(args, "W") || args.includes("."))) {
    return "git restore discards local changes";
  }
  if (sub === "push") {
    // A + refspec forces the update (`+main`, `HEAD:+main`); a bare -f, --force or + overrides a lease.
    const forcedRefspec = args.some((a) => !a.startsWith("-") && /(^|:)\+[^+]/.test(a));
    if (shortFlagHas(args, "f") || args.includes("--force") || forcedRefspec) {
      return "force push rewrites remote history";
    }
  }
  return null;
}

/** Every (subcommand, args) pair in a command, with global options stripped. */
export function gitInvocations(tokens: string[]): Array<{ sub: string; args: string[] }> {
  const found: Array<{ sub: string; args: string[] }> = [];
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (baseName(token) !== "git") {
      i += 1;
      continue;
    }
    let j = i + 1;
    while (j < tokens.length) {
      const opt = tokens[j];
      if (SEPARATORS.has(opt)) break;
      const name = opt.split("=")[0];
      if (GIT_VALUE_FLAGS.has(name)) {
        j += opt.includes("=") ? 1 : 2;
        continue;
      }
      if (GIT_BARE_FLAGS.has(name) || (opt.startsWith("-") && !opt.startsWith("--") && opt.length > 1)) {
        j += 1;
        continue;
      }
      break;
    }
    if (j >= tokens.length || SEPARATORS.has(tokens[j])) {
      i = j + 1;
      continue;
    }
    const sub = tokens[j];
    const args: string[] = [];
    let k = j + 1;
    while (k < tokens.length && !SEPARATORS.has(tokens[k])) {
      args.push(tokens[k]);
      k += 1;
    }
    found.push({ sub, args });
    i = k;
  }
  return found;
}

const GH_VALUE_FLAGS = new Set(["-R", "--repo", "--hostname"]);
const MERGE_ENDPOINT = /(^|\/)(pulls\/[^/\s]+\/merge|repos\/[^/\s]+\/[^/\s]+\/merges)\/?(\?.*)?$/;
const GRAPHQL_MERGE = /\b(mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest)\b/;
const MERGE_HINT = "run: bash scripts/merge-pr.sh <pr-number>";

/** The argument list of every `gh` invocation. */
export function ghInvocations(tokens: string[]): string[][] {
  const found: string[][] = [];
  let i = 0;
  while (i < tokens.length) {
    if (baseName(tokens[i]) !== "gh") {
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

/** The arguments in flag or positional position, with the values of value-taking flags removed. */
function withoutFlagValues(args: string[]): string[] {
  const out: string[] = [];
  for (let j = 0; j < args.length; j++) {
    if (GH_MERGE_VALUE_FLAGS.has(args[j])) j += 1;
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
  if (group === "api" && args.some((a) => MERGE_ENDPOINT.test(a) || GRAPHQL_MERGE.test(a))) {
    return `merging through the GitHub API skips the risk tier and the CI lock; ${MERGE_HINT}`;
  }
  return null;
}

/** The normalized git verdict for a whole shell command: a reason to block, or null. */
export function dangerousGitCommand(command: string): string | null {
  for (const { sub, args } of gitInvocations(expandPayloads(tokenizeArgs(command)))) {
    const reason = classifyGitInvocation(sub, args);
    if (reason) return reason;
  }
  return null;
}

/** The gh verdict for a whole shell command: a PR merge outside scripts/merge-pr.sh, or null. */
export function dangerousGhCommand(command: string): string | null {
  for (const args of ghInvocations(expandPayloads(tokenizeArgs(command)))) {
    const reason = classifyGhInvocation(args);
    if (reason) return reason;
  }
  return null;
}

/** Git first, then gh: the same order as git-argv.js classify(). */
export function dangerousCommand(command: string): string | null {
  return dangerousGitCommand(command) ?? dangerousGhCommand(command);
}

// Conventional Commits specifies `type(scope)!:`, but many repositories write
// `type!(scope):`. Accept both; the leading type is what matters.
const CONVENTIONAL_RE =
  /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)!?(?:\([^)]+\))?!?:\s.+/;

const PROTECTED_BRANCH_RE = /(?:^|\s|[:])(?:main|master)(?:\s|$)/;
const PROTECTED_BRANCHES = ["main", "master"] as const;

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

// Command-aware branch resolution: `git commit|push` in a bash command must
// be judged against the repo it will actually run in, not the agent process
// cwd (which is the session root — often a different repository).
// Resolve the directory: the last `cd <path>` before it (within the command
// prefix), overridden by the last `git -C <path>` anywhere in the command.
// Fail-closed: unresolvable paths fall back to the process cwd — previous
// behavior, over-blocks, never under-blocks.
function commandGitCwd(command: string, upTo: number, fallback: string): string {
  const head = command.slice(0, upTo);
  const cdMatches = [
    ...head.matchAll(/\bcd\s+(?:"([^"]+)"|'([^']+)'|([^&|;<(`$][^\s&|;<>]*))/g),
  ];
  const cMatches = [
    ...command.matchAll(/\bgit\s+-C\s+(?:"([^"]+)"|'([^']+)'|([^&|;<(`$][^\s&|;<>]*))/g),
  ];
  const m = cMatches.length
    ? cMatches[cMatches.length - 1]
    : cdMatches.length
      ? cdMatches[cdMatches.length - 1]
      : null;
  if (!m) return fallback;
  const p = m[1] ?? m[2] ?? m[3];
  if (!p || p.includes("$") || p.includes("`")) return fallback;
  try {
    const abs = resolve(fallback, p);
    return statSync(abs).isDirectory() ? abs : fallback;
  } catch {
    return fallback;
  }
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

/** Everything the tool_call handler decides, as a pure function (testable). */
export function evaluateBashCall(
  command: string,
  opts: {
    landMode: boolean;
    hasRepo: boolean;
    branchFor: (upTo: number) => string | undefined;
  },
): string | null {
  const gitReason = dangerousCommand(command);
  if (gitReason) return `BLOCKED: ${gitReason}. Use a safer approach or ask the user.`;

  if (!opts.hasRepo) return null;

  const pushBranch = opts.branchFor(command.length) ?? "unknown";
  if (/git\s+push/.test(command) && !opts.landMode && protectedPushTarget(command, pushBranch)) {
    return "BLOCKED: Direct push to protected branch. Use kickoff-branch + release-branch.";
  }

  if (/git\s+commit/.test(command)) {
    const commitBranches = [...command.matchAll(/\bgit\s+commit\b/g)].map(
      (m) => opts.branchFor(m.index ?? 0) ?? "unknown",
    );
    const hit = commitBranches.find((b) => (PROTECTED_BRANCHES as readonly string[]).includes(b));
    if (hit) {
      return `BLOCKED: Direct commits to '${hit}' are forbidden. Use a feature branch.`;
    }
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

function protectedPushTarget(command: string, branch: string): boolean {
  // Judge only the push segment (up to the next command separator): a protected
  // name in trailing prose or a later command must not block an unrelated
  // feature push (BUG-2026-11-03-guard-push-target-matches-text).
  const pushSegment = command.split(/[;&|]/)[0] ?? command;
  if (PROTECTED_BRANCH_RE.test(pushSegment)) return true;
  const trimmed = command.trim();
  return (
    branch === "main" &&
    (trimmed === "git push" || trimmed === "git push origin")
  );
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

    const sessionRoot = process.cwd();
    const verdict = evaluateBashCall(command, {
      landMode: process.env.GIT_BIGPOWERS_LAND === "1",
      // `undefined` means "there is no repo here"; the guard then only judges
      // the argv rules, which need no branch.
      branchFor: (upTo: number) =>
        inGitRepo(sessionRoot)
          ? currentBranch(commandGitCwd(command, upTo, sessionRoot))
          : undefined,
      hasRepo: inGitRepo(sessionRoot),
    });
    if (verdict) return { block: true, reason: verdict };
  });
}
