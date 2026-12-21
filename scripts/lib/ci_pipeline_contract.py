import glob, os, re, sys, yaml

d = sys.argv[1]
GATES = {"sync", "verification-gates", "skill-verify", "story-verify"}
RETIRED = ["publish.yml", "sync-skills.yml", "golden-suite.yml"]
EXEMPT = {"agent-locks.yml", "agentics-maintenance.yml"}
bad = []

def load(path):
    with open(path) as f:
        return yaml.safe_load(f) or {}

def cancels(block):
    # Literal true cancels; an expression or false does not cancel a push run.
    return isinstance(block, dict) and block.get("cancel-in-progress") is True

def needs_of(job):
    needs = job.get("needs", [])
    return {needs} if isinstance(needs, str) else set(needs)

def ancestors(jobs, name):
    seen, todo = set(), list(needs_of(jobs.get(name, {})))
    while todo:
        n = todo.pop()
        if n not in seen:
            seen.add(n)
            todo.extend(needs_of(jobs.get(n, {})))
    return seen

def deploys_pages(job):
    return any(str(st.get("uses", "")).startswith("actions/deploy-pages@")
               for st in job.get("steps") or [])

def main_only(cond):
    return ("refs/heads/main" in cond and
            ("github.event_name == 'push'" in cond or "workflow_dispatch" in cond))

def on_block(doc):
    # PyYAML parses the bare key `on` as boolean True.
    return doc.get("on", doc.get(True)) or {}

def run_gated_by_pipeline(doc, job_name):
    """A deploy outside the pipeline is legal only when the pipeline gates it:
    workflow_run on Test Build Release + completed, and a job on the deploy's own
    needs: chain requires a successful run on main. Gating propagates through
    needs:, so the condition may sit on build rather than deploy. This keeps
    BUG-2026-10-25-pages-not-gated fixed."""
    onb = on_block(doc)
    if not isinstance(onb, dict):
        return False
    wr = onb.get("workflow_run") or {}
    if not isinstance(wr, dict):
        return False
    wfs = wr.get("workflows") or []
    wfs = [wfs] if isinstance(wfs, str) else list(wfs)
    if "Test Build Release" not in wfs:
        return False
    types = wr.get("types") or []
    types = [types] if isinstance(types, str) else list(types)
    if "completed" not in types:
        return False
    jobs = doc.get("jobs") or {}
    for name in {job_name} | ancestors(jobs, job_name):
        cond = str((jobs.get(name) or {}).get("if", ""))
        if "conclusion == 'success'" in cond and "head_branch == 'main'" in cond:
            return True
    return False

pipe_path = os.path.join(d, "test-build-release.yml")
if not os.path.isfile(pipe_path):
    bad.append("test-build-release.yml missing")
else:
    pipe = load(pipe_path)
    jobs = pipe.get("jobs", {})
    missing = GATES - set(jobs)
    if missing:
        bad.append(f"pipeline lacks gate jobs: {sorted(missing)}")
    # Gate jobs: the four named ones plus any other job that needs nothing —
    # a new root job is a gate until it says otherwise with a needs: edge.
    gate_jobs = (GATES | {n for n, j in jobs.items() if not needs_of(j)}) - {"release"}
    rel = jobs.get("release")
    if not rel:
        # v3 pair: release may live in release.yml, gated by a successful pipeline
        # run on main, so a workflow-level cancel cannot kill a mid-publish release.
        rel_wf = os.path.join(d, "release.yml")
        rel_doc = load(rel_wf) if os.path.isfile(rel_wf) else None
        if rel_doc is None or not run_gated_by_pipeline(rel_doc, "release"):
            bad.append("no release job in the pipeline and no workflow_run-gated "
                       "release.yml (release must follow a successful run on main)")
        else:
            rjob = (rel_doc.get("jobs") or {}).get("release") or {}
            if cancels(rel_doc.get("concurrency")) or cancels(rjob.get("concurrency")):
                bad.append("release.yml: release can be cancelled in progress")
    pages = [n for n, j in jobs.items() if deploys_pages(j)]
    for name in pages:
        job, up = jobs[name], ancestors(jobs, name)
        if not gate_jobs <= up:
            bad.append(f"{name}: Pages deploy does not need: {sorted(gate_jobs - up)}")
        conds = [str(jobs[n].get("if", "")) for n in up | {name} if n in jobs]
        if any("always()" in c or "cancelled()" in c for c in conds):
            bad.append(f"{name}: Pages deploy runs even when a gate fails (always()/cancelled())")
        if not any(main_only(c) for c in conds):
            bad.append(f"{name}: Pages deploy is not limited to main")
        if cancels(pipe.get("concurrency")) or cancels(job.get("concurrency")):
            bad.append(f"{name}: Pages deploy can be cancelled in progress")
        if not isinstance(job.get("concurrency"), dict) or not job["concurrency"].get("group"):
            bad.append(f"{name}: Pages deploy has no concurrency group")
    if rel:
        needs = needs_of(rel)
        if not gate_jobs <= needs:
            bad.append(f"release does not need: {sorted(gate_jobs - needs)}")
        cond = str(rel.get("if", ""))
        if "github.event_name == 'push'" not in cond or "refs/heads/main" not in cond:
            bad.append("release is not limited to push on main")
        if cancels(pipe.get("concurrency")) or cancels(rel.get("concurrency")):
            bad.append("release can be cancelled in progress")

for name in RETIRED:
    if os.path.exists(os.path.join(d, name)):
        bad.append(f"retired workflow still present: {name}")

# Rule 6, v3 pair: exactly one Pages deploy, either inside the pipeline (gated by
# needs: on every gate job) or in deploy.yml (gated by a successful pipeline run).
# Anywhere else is an ungated deploy path.
deploy_sites = []
for path in sorted(glob.glob(os.path.join(d, "*.yml"))):
    fname = os.path.basename(path)
    doc = load(path)
    for job_name, job in (doc.get("jobs") or {}).items():
        if not deploys_pages(job):
            continue
        where = f"{fname}:{job_name}"
        if fname == "test-build-release.yml":
            deploy_sites.append(where)  # needs: edge already asserted above
        elif fname == "deploy.yml":
            if not run_gated_by_pipeline(doc, job_name):
                bad.append(f"{where}: deploy.yml is not gated by a successful "
                           "Test Build Release run on main (workflow_run + conclusion/head_branch)")
            else:
                deploy_sites.append(where)
        else:
            bad.append(f"{where}: Pages deploy outside the v3 pair "
                       "(move it to deploy.yml, gated by workflow_run)")
if not deploy_sites:
    bad.append("no Pages deploy job in test-build-release.yml or deploy.yml")

for path in sorted(glob.glob(os.path.join(d, "*.yml"))):
    name = os.path.basename(path)
    if name in EXEMPT:
        continue
    for job_name, job in (load(path).get("jobs") or {}).items():
        where = f"{name}:{job_name}"
        if "uses" in job:  # reusable-workflow call: no runner of its own
            continue
        if "ubuntu-latest" in str(job.get("runs-on", "")):
            bad.append(f"{where}: runs-on ubuntu-latest")
        if "timeout-minutes" not in job:
            bad.append(f"{where}: no timeout-minutes")
        for step in job.get("steps", []):
            uses = step.get("uses")
            if uses and not uses.startswith("./") and not re.search(r"@[0-9a-f]{40}$", uses):
                bad.append(f"{where}: action not SHA-pinned: {uses}")

for b in bad:
    print(f"FAIL: {b}")
sys.exit(1 if bad else 0)
