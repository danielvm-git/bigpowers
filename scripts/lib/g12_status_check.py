import sys, re, subprocess
from pathlib import Path
import yaml

specs = Path(sys.argv[1])
repo = specs.parent
epics_dir = specs / "epics"
exec_path = specs / "execution-status.yaml"
rp_path = specs / "release-plan.yaml"

problems = []
archived_skipped = 0

# Status vocabulary normalisation — different skills have written different
# words for the same state over the repo's history.
ALIASES = {
    "passing": "done",
    "complete": "done",
    "completed": "done",
    "todo": "backlog",
    "planned": "backlog",
    "not-started": "backlog",
}


def norm(v):
    return ALIASES.get(str(v).strip().lower(), str(v).strip().lower())


exec_data = yaml.safe_load(exec_path.read_text(encoding="utf-8")) or {}
dev = exec_data.get("development_status") or {}
stories = exec_data.get("stories") or {}

# --- Check 1: LIVE epic.yaml story status vs execution-status.yaml ---
for epic_file in sorted(epics_dir.rglob("epic.yaml")):
    rel = epic_file.relative_to(specs)
    if "archive" in epic_file.relative_to(epics_dir).parts:
        archived_skipped += 1
        continue

    try:
        ed = yaml.safe_load(epic_file.read_text(encoding="utf-8")) or {}
    except Exception as exc:
        problems.append(f"unparseable epic shard {rel}: {exc}")
        continue

    for story in ed.get("stories") or []:
        if not isinstance(story, dict):
            continue
        sid = story.get("id")
        declared = story.get("status")
        if not sid or not declared:
            continue
        if not re.match(r"^e\d+s\d+$", str(sid)):
            continue

        sot_detail = stories.get(sid, {})
        sot_detail = sot_detail.get("status") if isinstance(sot_detail, dict) else None
        sot_summary = dev.get(sid)

        if sot_detail is not None and norm(sot_detail) != norm(declared):
            problems.append(
                f"{sid}: {rel} says '{declared}' but execution-status.yaml "
                f"stories.{sid}.status says '{sot_detail}'"
            )
        if sot_summary is not None and norm(sot_summary) != norm(declared):
            problems.append(
                f"{sid}: {rel} says '{declared}' but execution-status.yaml "
                f"development_status.{sid} says '{sot_summary}'"
            )

# --- Check 2: release-plan.yaml capsule_dir resolves ---
if rp_path.exists():
    rp = yaml.safe_load(rp_path.read_text(encoding="utf-8")) or {}
    for ep in rp.get("epics") or []:
        if not isinstance(ep, dict):
            continue
        cd = ep.get("capsule_dir")
        if cd and not (specs / cd).is_dir():
            problems.append(
                f"{ep.get('id')}: release-plan.yaml capsule_dir '{cd}' does not exist"
            )

# --- Check 3: no epic has both a live and an archived capsule ---
archive_dir = epics_dir / "archive"
if archive_dir.is_dir():
    live = {p.name for p in epics_dir.iterdir() if p.is_dir() and p.name != "archive"}
    for p in archive_dir.iterdir():
        if p.is_dir() and p.name in live:
            problems.append(
                f"{p.name}: capsule exists both live and under archive/ — "
                f"authoritative status is undecidable"
            )

# --- Check 4: epic status agrees across files and with its stories ---
# release-plan.yaml says 'scoped' and 'released' where execution-status.yaml
# says 'backlog' and 'done' (BUG-2026-11-03-epic-status-rollup-drift).
EPIC_ALIASES = {"scoped": "backlog", "released": "done"}


def epic_norm(v):
    n = norm(v)
    return EPIC_ALIASES.get(n, n)


rp_status = {}
if rp_path.exists():
    for ep in (yaml.safe_load(rp_path.read_text(encoding="utf-8")) or {}).get("epics") or []:
        if isinstance(ep, dict) and ep.get("id"):
            rp_status[ep["id"]] = ep.get("status")
epic_sections = exec_data.get("epics") or {}
live_story_status = {}

for epic_file in sorted(epics_dir.rglob("epic.yaml")):
    if "archive" in epic_file.relative_to(epics_dir).parts:
        continue
    ed = yaml.safe_load(epic_file.read_text(encoding="utf-8")) or {}
    eid = str(ed.get("id") or "")
    if not re.match(r"^e\d+$", eid):
        continue
    detail = epic_sections.get(eid)
    sources = {
        "development_status": dev.get(eid),
        "epics": detail.get("status") if isinstance(detail, dict) else None,
        "release-plan.yaml": rp_status.get(eid),
        str(epic_file.relative_to(specs)): ed.get("status"),
    }
    seen = {k: v for k, v in sources.items() if v}
    if len({epic_norm(v) for v in seen.values()}) > 1:
        problems.append(
            f"{eid}: epic status disagrees — "
            + ", ".join(f"{k}={v}" for k, v in seen.items())
        )

    sids = [
        str(s["id"]) for s in ed.get("stories") or []
        if isinstance(s, dict) and re.match(r"^e\d+s\d+$", str(s.get("id", "")))
    ]
    for sid in sids:
        if dev.get(sid) is not None:
            live_story_status[sid] = norm(dev[sid])
    states = [live_story_status.get(sid) for sid in sids]
    if not sids or None in states or not dev.get(eid):
        continue
    all_done = all(st == "done" for st in states)
    epic_sot = epic_norm(dev[eid])
    if all_done and epic_sot != "done":
        problems.append(
            f"{eid}: all {len(sids)} stories are done in execution-status.yaml "
            f"but the epic is '{dev[eid]}'"
        )
    if epic_sot == "done" and not all_done:
        open_ids = [sid for sid, st in zip(sids, states) if st != "done"]
        problems.append(f"{eid}: epic is done but {', '.join(open_ids)} are not")

# --- Check 5: tracked source tagged with a story the SoT calls backlog ---
# A story whose code shipped outside build-epic (e82, PR #118) stays 'backlog'
# in every status file, so the agreement checks above cannot see it.


def source_files():
    if (repo / ".git").exists():
        listed = subprocess.run(
            ["git", "-C", str(repo), "ls-files"], capture_output=True, text=True
        ).stdout.splitlines()
        paths = [repo / p for p in listed]
    else:
        paths = [p for p in repo.rglob("*") if p.is_file()]
    for p in paths:
        top = p.relative_to(repo).parts[0]
        # specs/ holds plans, dot-dirs and website/ hold generated copies.
        if top.startswith(".") or top in ("specs", "website", "node_modules"):
            continue
        yield p


backlog = {sid for sid, st in live_story_status.items() if st == "backlog"}
tagged = {}
for path in source_files() if backlog else ():
    try:
        text = path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        continue
    for line in re.findall(r"story:[^\n]*", text):
        for sid in re.findall(r"\be\d+s\d+\b", line):
            if sid in backlog:
                tagged.setdefault(sid, path.relative_to(repo))
for sid, path in sorted(tagged.items()):
    problems.append(
        f"{sid}: execution-status.yaml says backlog but {path} carries its "
        f"story tag — shipped work never recorded"
    )

# --- Check 6: state.yaml does not name a finished epic as active (GH #185) ---
state_path = specs / "state.yaml"
if state_path.exists():
    active = (yaml.safe_load(state_path.read_text(encoding="utf-8")) or {}).get("active_epic")
    if active and dev.get(active) and epic_norm(dev[active]) == "done":
        problems.append(
            f"{active}: state.yaml active_epic names it, but execution-status.yaml says it is done"
        )

if archived_skipped:
    print(f"  info: {archived_skipped} archived capsule(s) skipped (frozen history)")

if problems:
    for p in problems:
        print(f"  DRIFT {p}")
    print(f"\n{len(problems)} inconsistencies")
    sys.exit(1)

print("  ok  : epic shards, execution-status.yaml and release-plan.yaml agree")
sys.exit(0)
