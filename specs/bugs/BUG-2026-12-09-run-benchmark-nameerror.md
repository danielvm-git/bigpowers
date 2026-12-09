---
bug_id: BUG-2026-12-09-run-benchmark-nameerror
status: fixed
severity: medium
scope: run-benchmark skill
title: "run-benchmark.py crashed with NameError on every real run, so the run-benchmark skill produced no report"
files_changed: "scripts/lib/run-benchmark.js (replaces run-benchmark.py)"
approach: "Found while porting to Node; the port builds the report text and writes it with the atomic writer, as the code meant to"
risk_level: low
commit_message: "fix(scripts): run-benchmark writes its report (was a NameError); port to Node"
---

# BUG-2026-12-09: run-benchmark.py raised NameError on every run

Found while porting `run-benchmark.py` to Node (step 5 of the scripts lean map).

## Problem

`run_benchmark()` built the YAML text with `yaml.dump({...}, f, default_flow_style=False)`. The atomic-write
change (#181) replaced the `with open(...) as f:` block with `atomic_write_text(yaml_path, yaml_text)` but left
the `f` argument in the `dump` call. `f` is not defined there:

```
$ python3 scripts/lib/run-benchmark.py develop-tdd
  File ".../run-benchmark.py", line 191, in run_benchmark
    f,
NameError: name 'f' is not defined
```

So `bash scripts/run-benchmark.sh <skill>` and `--all` wrote nothing, and `--baseline` could not pin a baseline.
Nothing noticed: no gate runs the script, and the committed reports date from before the change.

## Fix

`scripts/lib/run-benchmark.js` writes the same two files (`BENCHMARK-<skill>-<date>.yaml`,
`benchmark-<skill>.json`) and the baseline copies. Checked against the Python with the one line removed, on all
three benchmark definitions (two have real code graders) plus `--baseline`: the 8 report files and the console
output are byte-identical, including PyYAML's layout (sorted keys, unindented sequences, `1.0` floats, a quoted date).

## Verify

- `node --test tests/okf-benchmark.test.js`
- `bash scripts/run-benchmark.sh develop-tdd` writes `specs/benchmarks/reports/BENCHMARK-develop-tdd-<today>.yaml`
