# story: e58s01 e58s07
# Run an A/B baseline: vanilla agent vs. bigpowers

Run this by hand on a Mac. It makes paid model calls, so no CI job does it. What the arms, tasks and
report fields mean is in [`SCHEMA.md`](SCHEMA.md), section "A/B outcome eval".

## What you need

- Docker Desktop, running
- Node 22 or later, Python 3.10 or later, and a clone of bigpowers on `main`
- The pi CLI signed in to the `opencode-go` provider. The runner copies `~/.pi/agent/auth.json` into
  each container; set `AB_PI_AUTH` to use another file.

## Run it

1. Update and install, from the repo root:

   ```bash
   git switch main && git pull
   npm ci
   python3 -m pip install --user -r requirements.txt
   ```

2. Start the sandbox. The first build takes about 2 minutes. `status` must report nothing missing.

   ```bash
   bash scripts/ab-sandbox.sh up
   bash scripts/ab-sandbox.sh status
   ```

3. Check the sign-in and the isolation tests. None of the sandbox tests may be skipped.

   ```bash
   pi auth check --provider opencode-go
   python3 tests/test_ab_sandbox.py
   ```

4. Smoke test one small task (under 1 cent, about a minute). Both arms must finish without
   `AGENT-ERROR`. If they do not, stop here.

   ```bash
   bash scripts/run-ab-eval.sh --tasks ab-01 --k 1 --out /tmp/bp-ab-smoke
   ```

5. Run the baseline. `caffeinate` keeps the Mac awake. A record is saved after every run, so you can
   watch `ab-live.jsonl` grow to 120 lines.

   ```bash
   caffeinate -i bash scripts/run-ab-eval.sh --tasks ab-09,ab-11,ab-13,ab-17,ab-19,ab-20 \
     --k 10 --out /tmp/bp-ab-baseline
   ```

6. Pin the result and stop the sandbox:

   ```bash
   D=$(date +%F)
   cp /tmp/bp-ab-baseline/AB-*.yaml specs/benchmarks/reports/AB-$D-pi-docker-flash-k10-hard.yaml
   cp /tmp/bp-ab-baseline/ab-runs-*.jsonl specs/benchmarks/reports/ab-runs-$D-pi-docker-flash-k10-hard.jsonl
   bash scripts/ab-sandbox.sh down
   ```

## Cost and time

These are totals from past runs of the same model (`opencode-go/deepseek-v4.1-flash`), one run after
another. The catalog, the scripts and the model's price may have changed since.

| Run | Runs | Cost | Time | Source in `reports/` |
|---|---|---|---|---|
| Baseline above: 6 tasks, 2 arms, k=10 | 120 | $1.31 | 3.5 h | `ab-runs-2026-11-03-pi-docker-flash-k10-hard.jsonl` |
| of which `bigpowers` | 60 | $0.87 | 2.2 h | same |
| of which `vanilla` | 60 | $0.44 | 1.3 h | same |
| 8 small tasks (`ab-01`–`ab-08`), 2 arms, k=10 | 160 | $0.60 | 0.8 h | `ab-runs-2026-11-02-deepseek-v4.1-flash-k10.jsonl` (opencode, no Docker) |

## Calibrate ab-21 to ab-25 (e98s01)

Vanilla only, 50 runs. After step 4 above:

```bash
caffeinate -i bash scripts/run-ab-eval.sh --arms vanilla --tasks ab-21,ab-22,ab-23,ab-24,ab-25 \
  --k 10 --out /tmp/bp-ab-calibrate
D=$(date +%F)
cp /tmp/bp-ab-calibrate/AB-*.yaml specs/benchmarks/reports/AB-$D-pi-docker-flash-k10-calibrate.yaml
cp /tmp/bp-ab-calibrate/ab-runs-*.jsonl specs/benchmarks/reports/ab-runs-$D-pi-docker-flash-k10-calibrate.jsonl
```

Read `per_task_score`. The e98s01 check looks for `AB-2027-*.yaml`, so a run dated 2026 will not
satisfy it.

## Compare a cut catalog (epic e56)

List the skills to keep, one per line, then add the `bp-subset` arm:

```bash
caffeinate -i bash scripts/run-ab-eval.sh --arms vanilla,bigpowers,bp-subset \
  --skills-file specs/benchmarks/ab/skill-sets/core.txt \
  --tasks ab-09,ab-11,ab-13,ab-17,ab-19,ab-20 --k 10 --out /tmp/bp-ab-cut
```

Each extra arm costs at most about what the `bigpowers` arm does: $0.87 and 2.2 h. Read
`deltas_vs_bigpowers.bp-subset` for cut against full and `deltas_vs_vanilla` for both against
vanilla. The seed file (`ab/arms/bigpowers/CLAUDE.md`) names the six skills in `core.txt`, so keep
those in any list, or edit the seed and say so next to the result.

## What this baseline can and cannot show

- **Cost, time and diff size:** yes. In November the `bigpowers` arm cost 2.0 times as much as vanilla
  per run and took 1.7 times as long.
- **A drop in pass rate:** only a large one. Vanilla passed 59 of 60 runs in November, so there is
  almost no room for a gain to show. No task is in the useful 20–80% band
  (`TASK-REVIEW_LATEST.md`).
- **Old against new numbers:** compare the deltas, not the raw rates. The `bigpowers` arm now
  copies only the scripts a user gets.

## If something goes wrong

- **`MISSING` in `status`:** run `bash scripts/ab-sandbox.sh up` again.
- **Many `AGENT-ERROR` lines:** usually rate limits, quota or an expired sign-in. Stop, wait, and
  start again with a new `--out` folder. Do not mix runs of two models or two days in one report.
- **The run stops halfway:** the finished runs are in `ab-live.jsonl`, but no report is written.
