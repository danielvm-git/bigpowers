#!/usr/bin/env python3
"""Resolve bookkeeping merge conflicts without a human/agent in the loop.

Usage:
  resolve-bookkeeping.py union <conflicted-file>
  resolve-bookkeeping.py narrative <conflicted-file>

Input is a file containing git conflict markers (<<<<<<< / ======= / >>>>>>>).
Output overwrites the file with a resolved version. Pure stdlib — no PyYAML.

Modes:
  union     — append-only ledgers (specs/agent-locks.yaml): keep both sides.
  narrative — state.yaml / execution-status.yaml: hunks inside narrative
              fields (handoff, next_skill, notes, prior_handoff) keep both
              sides (ours first); all other hunks keep ours (the branch).
"""
import re
import sys

NARRATIVE_KEYS = {"handoff", "next_skill", "notes", "prior_handoff"}
HUNK_START = re.compile(r"^<<<<<<< ")
HUNK_SEP = re.compile(r"^=======\s*$")
HUNK_END = re.compile(r"^>>>>>>> ")
KEY_LINE = re.compile(r"^(\s*)([A-Za-z_][\w-]*):")


def resolve(lines, mode):
    out = []
    i = 0
    current_key = None
    while i < len(lines):
        if HUNK_START.match(lines[i]):
            ours = []
            i += 1
            while not HUNK_SEP.match(lines[i]):
                ours.append(lines[i])
                i += 1
            i += 1  # skip =======
            theirs = []
            while not HUNK_END.match(lines[i]):
                theirs.append(lines[i])
                i += 1
            i += 1  # skip >>>>>>>
            if mode == "union":
                out.extend(ours)
                out.extend(theirs)
            elif mode == "narrative" and current_key in NARRATIVE_KEYS:
                # Single-value fields (next_skill) keep ours; narrative blocks
                # (handoff, notes, prior_handoff) keep both, ours first.
                if all(re.match(r"^\s*next_skill:", l) or not l.strip()
                       for l in ours + theirs):
                    out.extend(ours)
                else:
                    out.extend(ours)
                    out.extend(theirs)
            else:
                out.extend(ours)
        else:
            m = KEY_LINE.match(lines[i])
            if m:
                current_key = m.group(2)
            out.append(lines[i])
            i += 1
    return out


def main():
    if len(sys.argv) != 3 or sys.argv[1] not in ("union", "narrative"):
        sys.exit("usage: resolve-bookkeeping.py {union|narrative} <file>")
    mode, path = sys.argv[1], sys.argv[2]
    with open(path) as fh:
        lines = fh.read().splitlines(keepends=True)
    if not any(HUNK_START.match(l) for l in lines):
        return  # already clean
    resolved = resolve(lines, mode)
    with open(path, "w") as fh:
        fh.writelines(resolved)
    return 0


if __name__ == "__main__":
    sys.exit(main())
