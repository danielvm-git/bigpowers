# story: e23s01
# Benchmark YAML Schema
# story: e48s01

Each file in `specs/benchmarks/` defines how to measure a skill's quality via
pass@k scoring with N-run delta grading. The `run-benchmark` skill reads these definitions.

## File naming

`specs/benchmarks/<skill-name>.yaml` — one file per skill under test.

## Full schema (v2)

```yaml
skill: <skill-name>
version: "2"                 # v2 adds split, runs, with/without delta
runs: 3                      # runs per scenario for statistical significance (default 3)
scenarios:
  - id: s01
    name: "short description"
    split: train | validation # train = iteration guidance; validation = authoritative
    prompt: |
      "..."
    grader:
      type: code | rubric
      command: "bash -c '...'"   # code grader: exit 0 = PASS
      criteria:                  # rubric grader: ≥ 80% yes = PASS
        - "The output contains X"
    weight: 1.0              # contribution to pass@k (default 1.0)
```

## pass@k calculation

`pass@k = sum(weight × pass_rate per scenario) / sum(all weights)` where `pass_rate = passes / runs`.

Calculated separately for train/validation splits and with/without-skill modes.
Delta `Δ = pass@k_with − pass@k_without` isolates the skill's contribution. Negative delta = regression.

`run-benchmark.sh` runs no agent, so it cannot measure the without-skill arm. Since e58s01 it
reports that arm as `null` and prints `UNMEASURED` (it used to force it to 0, which made every
delta look positive). Real with/without numbers come from the A/B runner below.

## A/B outcome eval (e58s01)

`bash scripts/run-ab-eval.sh` runs the same tasks with and without bigpowers through a real
agent CLI and grades only the outcome. It is advisory: exit 0 after a run, 2 on config errors.
To run a baseline, follow [`RUN-BASELINE_LATEST.md`](RUN-BASELINE_LATEST.md).

PR 246 deleted this harness and it came back with one adapter and only what scoring needs. The
opencode, claude, gemini, codex and host-pi adapters, the value stream map, waste and lean views
(e58s08–s10), the shard progress view and the `bp-core`, `bp-skills` and `tdd-line` arms stay in
git history (`afb7521f^`). Older reports in `reports/` still carry their fields. Transcripts are
still saved, so the value stream map can be computed later from them.

The harness is maintainer tooling: it needs Python and Docker and is not in the npm package.

- **Config:** `specs/benchmarks/ab/config.yaml` — `arms` (setup commands) and `adapters` (command
  templates; the prompt is in `$AB_PROMPT`). `--adapter-cmd` runs any other command.
- **Tasks:** `specs/benchmarks/ab/tasks/<id>/` with `task.yaml` (`id`, `prompt`, `protected`,
  `grade`, `timeout_s`, optional `score` and `audit`), `fixture/` (what the agent sees), `hidden/`
  (copied in only after the agent exits) and `solution/` (reference; the unit tests check fixture
  fails, solution passes). Prompts never name bigpowers. A `grade` command must name test
  **files/globs** (`node --test test/*.test.js`): on node 24 a bare `node --test test/` resolves the
  directory as a module path and exits 1, which silently pins that task's pass rate at 0.
- **No wall-clock bounds in a grade.** Node timers can read 1 ms short and a busy machine adds any
  amount, so leave slack below, judge an upper bound on the fastest of a few attempts, or freeze
  `Date` (BUG-2026-11-03-story-verify-e58-eval-flake). `tests/fixtures/ab-hostile-clock.mjs`
  replays both effects against the reference solutions.
- **Arms:** `vanilla`; `bigpowers` (every skill, `scripts/`, the seed in `ab/arms/bigpowers/`);
  `bp-subset` (the same with only the skills in `--skills-file`, for epic e56); `bp-seed` (the seed
  alone). A skills file has one skill name per line and `#` comments; examples are in
  `ab/skill-sets/`. The report's `arm_setup` records the exact list.
- **Adapter `pi-docker` (e58s06, e58s07):** pi inside a fresh `bp-ab-agent` container per run.
  Start the sandbox once with `bash scripts/ab-sandbox.sh up` (`down`, `status`); it builds two
  images pinned by digest (`bp-ab-agent:pi-1.5.0`, `bp-ab-proxy:tinyproxy-1`), creates the
  internal network `bp-ab-internal` (no route to the internet) and starts the proxy, which allows
  `opencode.ai` and nothing else. The container mounts only the run's workdir and `$AB_HOME` (it
  gets a copy of your pi `auth.json`), runs as uid 1000 with `--cpus`/`--memory`/`--pids-limit`
  limits, and an in-container `timeout "$AB_TIMEOUT"` stops the agent before the runner's own
  timeout. `AB_TIMEOUT` is the task's `timeout_s` minus 30 s.
- **grade_wrapper (e58s07):** an adapter may declare `grade_wrapper`, a command template with
  `$AB_CMD`. The runner then runs the task's `grade`, `score` and `audit` through it, so
  agent-written code never executes on the host. `pi-docker` grades in a container with
  `--network none`. A grade that hangs counts as a fail.
- **Per run:** `pass`, `tampered` (an original line of a `protected` file was removed or changed,
  or the file was deleted), `protected_lines_added` (lines added to protected files, e.g. new
  tests from a TDD arm: counted, not flagged, since hidden tests decide `pass`), `diff_lines`,
  `duration_s`, `agent_error`, plus `cost_usd`, `input_tokens`, `output_tokens`, `turns` from the
  `pi-json` parser (`scripts/lib/ab_metrics.py`: sums assistant `message_end` usage; a `stopReason`
  of `error`/`aborted` or an aborted run marks an agent error).
- **Partial credit (e58s03):** a task's optional `score` command runs **hidden tests only**
  (`node --test --test-reporter=tap test-hidden/*.test.js`; piped output is not TAP without the
  flag). `score` = passed / (passed + failed + cancelled) over every `# pass` / `# fail` summary,
  or `null`. Tests an agent adds to visible files cannot raise it.
- **Audit:** an optional `audit` command runs extra tests from `audit/` after grading. Its failures
  are `bugs_opened`, outside `pass` and `score`. Only `ab-20` uses it.
- **Suite:** 17 tasks. `ab-01`–`ab-08` are small; the later ones have a `score`. Difficulty is
  reviewed in `TASK-REVIEW_LATEST.md`; candidates are in `HARDER-TASKS_LATEST.md`.
- **Order and live records (e58s05):** runs go round-robin (run 1 of every task and arm, then run
  2, …). Each record is appended to `<out>/ab-live.jsonl` as it finishes, and each agent transcript
  is saved to `<out>/traces/<task>-<arm>-<run>.jsonl.gz`.
- **Reports:** `<out>/AB-<date>.yaml` (per-arm and per-task rates and `mean_score`,
  `per_task_score`, `delta` = `bigpowers − vanilla` for pass rate and score, each with a seeded
  bootstrap 95% CI; `deltas_vs_vanilla` gives the same for every non-vanilla arm and
  `deltas_vs_bigpowers` for every arm against the full catalog) and `<out>/ab-runs-<date>.jsonl`
  (raw runs). `<out>` defaults to `specs/benchmarks/reports/`.

## Reports

- **YAML:** `specs/benchmarks/reports/BENCHMARK-<skill>-<YYYY-MM-DD>.yaml`
- **JSON:** `specs/benchmarks/reports/benchmark-<skill>.json` — `with_skill` / `without_skill` mean columns + delta

Reports are gitignored except when pinned as baselines.
