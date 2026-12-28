# story: e61s01 e95s01
# Plugin hook template — install as a Hermes plugin (CLI + gateway). Same verdict as the Claude guard.
# Docs: https://hermes-agent.nousresearch.com/docs/developer-guide/plugins
#
# The judge is scripts/hooks/host-judge.js of the bigpowers package. A copy of this file finds it in
# $BIGPOWERS_HOME, above this file, above the working directory (also node_modules/bigpowers), beside
# the `bigpowers` command, or in the global npm folder of `node`. When it cannot, it blocks.
import json
import os
import shutil
import subprocess
from pathlib import Path

JUDGE = Path("scripts/hooks/host-judge.js")


def find_judge(cwd):
    bin_path = shutil.which("bigpowers")
    node = shutil.which("node")
    starts = [
        os.environ.get("BIGPOWERS_HOME"),
        Path(__file__).resolve().parent,
        cwd,
        bin_path and Path(bin_path).resolve().parent,
        node and Path(node).parent / "../lib/node_modules/bigpowers",
    ]
    for start in filter(None, starts):
        start = Path(start).absolute()
        for folder in (start, *start.parents):
            for root in (folder, folder / "node_modules/bigpowers"):
                if (root / JUDGE).is_file():
                    return str(root / JUDGE)
    return None


def block(message):
    return {"action": "block", "message": message}


def judge(command, cwd):
    node = shutil.which("node")
    if not node:
        return block("BLOCKED: the bigpowers guard needs node to read this command. Install Node.js.")
    script = find_judge(cwd)
    if not script:
        return block("BLOCKED: the bigpowers guard cannot find the bigpowers package. "
                     "Run npm install -g bigpowers or set BIGPOWERS_HOME.")
    try:
        run = subprocess.run([node, script, "--format", "hermes", "--rm-root"], capture_output=True,
                             text=True, timeout=30, check=True,
                             input=json.dumps({"command": command, "cwd": cwd}))
        out = run.stdout.strip()
        return block(json.loads(out)["reason"]) if out else None
    except (OSError, subprocess.SubprocessError, ValueError, KeyError) as error:
        return block(f"BLOCKED: the bigpowers guard failed to read this command ({error}).")


def guard_terminal(tool_name, args=None, **kwargs):
    if tool_name != "terminal":
        return None
    args = args or {}
    command = args.get("command") or ""
    if not command:
        return None
    return judge(command, args.get("workdir") or os.getcwd())


def register(ctx):
    ctx.register_hook("pre_tool_call", guard_terminal)
