// story: e66s01 e95s01
// scenario: SC-e66s01-P1-03
// cline plugin hook template — register tool guards (no dynamic eval).
// kilocode ships this file unchanged.
//
// Commands are judged by the SAME helper as hooks/pre-tool-use.sh (scripts/lib/git-argv.js), so
// this host reaches the Claude guard's verdict. The helper is found through, in order:
//   1. BIGPOWERS_GIT_ARGV   path of scripts/lib/git-argv.js
//   2. BIGPOWERS_ROOT       a bigpowers checkout or installed package
//   3. the checkout above this file
//   4. the `bigpowers` command on PATH (npm install -g bigpowers)
// When node's helper cannot be found or gives no verdict, the command is BLOCKED and the reason
// says how to fix it: allowing what cannot be judged is the bug this template used to have.

import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HELPER = join("scripts", "lib", "git-argv.js");

function inside(dir: string): string | null {
  const f = join(dir, HELPER);
  return existsSync(f) ? f : null;
}

function findJudge(): string | null {
  const explicit = process.env.BIGPOWERS_GIT_ARGV;
  if (explicit) return existsSync(explicit) ? explicit : null;
  const root = process.env.BIGPOWERS_ROOT;
  if (root && inside(root)) return inside(root);

  let dir = process.cwd();
  try {
    dir = dirname(realpathSync(fileURLToPath(import.meta.url)));
  } catch {
    // The host loaded this file some other way: only the settings above can find the helper.
    dir = "";
  }
  for (let i = 0; dir && i < 8; i += 1) {
    if (inside(dir)) return inside(dir);
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }

  const which = spawnSync(process.platform === "win32" ? "where" : "which", ["bigpowers"], { encoding: "utf8" });
  const bp = which.status === 0 ? which.stdout.split(/\r?\n/)[0].trim() : "";
  if (bp) {
    try {
      const pkg = join(dirname(realpathSync(bp)), "..");
      if (inside(pkg)) return inside(pkg);
    } catch {
      // a dangling link: fall through to "not found"
    }
  }
  return null;
}

// Plain words with no git or gh token cannot hold a git or gh call (same fast path as the Claude guard).
function needsJudge(cmd: string): boolean {
  return /[^A-Za-z0-9 _./:=,@%+-]/.test(cmd) || /git|gh/i.test(cmd);
}

function verdict(cmd: string, cwd: string): string | null {
  if (/rm -rf \//.test(cmd)) return "dangerous command pattern: rm -rf /";
  if (!needsJudge(cmd)) return null;
  const judge = findJudge();
  if (!judge) {
    return "the bigpowers git guard cannot find scripts/lib/git-argv.js. Set BIGPOWERS_ROOT to your bigpowers checkout, or install bigpowers (npm install -g bigpowers).";
  }
  const dir = cwd && existsSync(cwd) ? cwd : process.cwd();
  const branch = spawnSync("git", ["-C", dir, "rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" });
  const run = spawnSync(process.execPath, [judge, "--stdin"], {
    input: cmd,
    encoding: "utf8",
    env: { ...process.env, GIT_GUARD_BRANCH: branch.status === 0 ? branch.stdout.trim() : "", GIT_GUARD_CWD: dir },
  });
  const out = (run.stdout || "").trim();
  if (out === "allow") return null;
  if (out.startsWith("block:")) return out.slice("block:".length).trim();
  return "the bigpowers git guard helper gave no verdict";
}

export function register(ctx: { registerHook: (event: string, fn: Function) => void }) {
  const events = ["tool.execute.before", "tool.execute.after", "session"] as const;
  for (const event of events) {
    ctx.registerHook(event, async (payload: { command?: string; cwd?: string }) => {
      const cmd = payload?.command ?? "";
      const reason = cmd ? verdict(cmd, payload?.cwd ?? "") : null;
      if (reason) return { decision: "block", reason: `BLOCKED: ${reason}` };
      return { decision: "allow" };
    });
  }
}
