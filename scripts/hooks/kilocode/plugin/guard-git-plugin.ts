// story: e67s01 e95s01
// scenario: SC-e67s01-P1-03
// kilocode plugin hook template — same verdict as the Claude guard (also blocks rm -rf /).
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The judge is scripts/hooks/host-judge.js of the bigpowers package. A copy of this file finds it in
// $BIGPOWERS_HOME, above this file, above the working directory (also node_modules/bigpowers), beside
// the `bigpowers` command, or in the global npm folder of `node`. When it cannot, it blocks.
const JUDGE = "scripts/hooks/host-judge.js";

function real(path: string): string {
  try { return realpathSync(path); } catch { return path; }
}

function findJudge(cwd: string): string | null {
  const bins = (process.env.PATH ?? "").split(":").filter(Boolean);
  const bin = bins.map((dir) => join(dir, "bigpowers")).find((file) => existsSync(file));
  const node = bins.map((dir) => join(dir, "node")).find((file) => existsSync(file));
  const starts = [
    process.env.BIGPOWERS_HOME,
    dirname(real(fileURLToPath(import.meta.url))),
    cwd,
    bin && dirname(real(bin)),
    node && join(dirname(node), "../lib/node_modules/bigpowers"),
  ];
  for (let dir of starts.filter(Boolean) as string[]) {
    for (;;) {
      for (const root of [dir, join(dir, "node_modules/bigpowers")]) {
        if (existsSync(join(root, JUDGE))) return join(root, JUDGE);
      }
      if (dirname(dir) === dir) break;
      dir = dirname(dir);
    }
  }
  return null;
}

const block = (reason: string) => ({ decision: "block", reason });

function judge(command: string, cwd: string) {
  if (!command) return { decision: "allow" };
  const script = findJudge(cwd);
  if (!script) {
    return block("BLOCKED: the bigpowers guard cannot find the bigpowers package. Run npm install -g bigpowers or set BIGPOWERS_HOME.");
  }
  // `node` from PATH: the host may run plugins in another runtime.
  const run = spawnSync("node", [script, "--format", "hook", "--rm-root"], {
    input: JSON.stringify({ command, cwd }), encoding: "utf8",
  });
  if (run.error || run.status !== 0) {
    return block("BLOCKED: the bigpowers guard needs node to read this command. Install Node.js.");
  }
  const out = run.stdout.trim();
  return out ? block(JSON.parse(out).reason) : { decision: "allow" };
}

export function register(ctx: { registerHook: (event: string, fn: Function) => void }) {
  const events = ["tool.execute.before", "tool.execute.after", "chat.message"] as const;
  for (const event of events) {
    ctx.registerHook(event, async (payload: { command?: string; cwd?: string }) =>
      judge(payload?.command ?? "", payload?.cwd ?? process.cwd()));
  }
}
