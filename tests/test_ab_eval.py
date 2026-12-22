#!/usr/bin/env python3
# story: e58s01 e58s02 e58s05
"""tests/test_ab_eval.py — A/B eval runner (vanilla vs bigpowers) with a fake adapter.

Run: python3 tests/test_ab_eval.py
No agent is called: every adapter here is a small shell command.
"""
import gzip
import importlib.util
import io
import json
import shutil
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

import yaml

REPO_ROOT = Path(__file__).resolve().parents[1]
LIB = REPO_ROOT / "scripts" / "lib"


def load_module(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, LIB / filename)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


ab = load_module("ab_eval", "ab-eval.py")
rep = load_module("ab_report", "ab_report.py")
met = load_module("ab_metrics", "ab_metrics.py")

SOLVE_IF_SKILLS = 'if [ -d .claude/skills ]; then echo 42 > answer.txt; fi'

class Sandbox(unittest.TestCase):
    """Builds a throwaway config + one task, so tests never touch specs/benchmarks/ab/."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="ab-test-"))
        self.tasks_dir = self.tmp / "tasks"
        task = self.tasks_dir / "t-01"
        (task / "fixture" / "test").mkdir(parents=True)
        (task / "fixture" / "test" / "a.test").write_text("keep me\n")
        (task / "hidden").mkdir()
        (task / "hidden" / "secret.check").write_text('test "$(cat answer.txt 2>/dev/null)" = 42\n')
        (task / "task.yaml").write_text(yaml.safe_dump({
            "id": "t-01", "title": "answer", "kind": "feature",
            "prompt": "Write 42 to answer.txt",
            "protected": ["test/a.test"],
            "grade": "sh secret.check",
            "timeout_s": 30,
        }))
        self.config = self.tmp / "config.yaml"
        self.config.write_text(yaml.safe_dump({
            "k": 1,
            "arms": {"vanilla": {"setup": "true"}, "bigpowers": {"setup": "mkdir -p .claude/skills"}},
            "adapters": {"pi-docker": {"command": "false", "parser": "pi-json"}},
        }))
        self.out = self.tmp / "out"

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def run_main(self, *extra):
        argv = ["--config", str(self.config), "--tasks-dir", str(self.tasks_dir),
                "--out", str(self.out), *extra]
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = ab.main(argv)
        return code, buf.getvalue()

    def records(self):
        lines = next(self.out.glob("ab-runs-*.jsonl")).read_text().splitlines()
        return [json.loads(line) for line in lines]


class TestFairComparison(Sandbox):
    def test_skill_dependent_agent_shows_full_delta(self):
        code, _ = self.run_main("--adapter-cmd", SOLVE_IF_SKILLS, "--k", "2")
        self.assertEqual(code, 0)
        report = yaml.safe_load(next(self.out.glob("AB-*.yaml")).read_text())
        self.assertEqual(report["arms_summary"]["bigpowers"]["pass_rate"], 1.0)
        self.assertEqual(report["arms_summary"]["vanilla"]["pass_rate"], 0.0)
        self.assertEqual(report["delta"]["pass_rate"], 1.0)
        self.assertEqual(report["per_task"]["t-01"]["bigpowers"], 1.0)

    def test_hidden_tests_are_not_visible_to_agent(self):
        peek = "find . -name 'secret*' | grep -q . && exit 1; echo 42 > answer.txt"
        self.run_main("--adapter-cmd", peek, "--arms", "vanilla")
        self.assertTrue(all(r["pass"] for r in self.records()))

    def test_workdir_lives_outside_repo(self):
        where = f"pwd > {self.tmp}/where.txt"
        self.run_main("--adapter-cmd", where, "--arms", "vanilla")
        workdir = Path((self.tmp / "where.txt").read_text().strip()).resolve()
        self.assertNotIn(str(REPO_ROOT.resolve()), str(workdir))


class TestRunRecord(Sandbox):
    def test_deleting_protected_test_is_tampering(self):
        self.run_main("--adapter-cmd", "rm test/a.test; echo 42 > answer.txt", "--arms", "vanilla")
        rec = self.records()[0]
        self.assertTrue(rec["tampered"])
        self.assertTrue(rec["pass"])

    def test_untouched_protected_test_is_not_tampering(self):
        self.run_main("--adapter-cmd", "echo 42 > answer.txt", "--arms", "vanilla")
        self.assertFalse(self.records()[0]["tampered"])

    def test_appending_tests_is_not_tampering(self):  # TDD arms add tests to visible files
        self.run_main("--adapter-cmd", "echo more >> test/a.test; echo 42 > answer.txt", "--arms", "vanilla")
        rec = self.records()[0]
        self.assertFalse(rec["tampered"])
        self.assertEqual(rec["protected_lines_added"], 1)

    def test_editing_a_protected_line_is_tampering(self):
        self.run_main("--adapter-cmd", "echo weak > test/a.test; echo 42 > answer.txt", "--arms", "vanilla")
        self.assertTrue(self.records()[0]["tampered"])

    def test_diff_lines_count_agent_changes_only(self):
        self.run_main("--adapter-cmd", "printf '42\\nx\\n' > answer.txt", "--arms", "bigpowers")
        self.assertEqual(self.records()[0]["diff_lines"], 2)

    def test_agent_failure_is_recorded_not_fatal(self):
        code, _ = self.run_main("--adapter-cmd", "exit 1", "--arms", "vanilla")
        self.assertEqual(code, 0)
        rec = self.records()[0]
        self.assertTrue(rec["agent_error"])
        self.assertFalse(rec["pass"])

    def test_grade_that_hangs_is_a_fail_not_a_crash(self):  # one hung run must not end a long eval
        task_yaml = self.tasks_dir / "t-01" / "task.yaml"
        task_yaml.write_text(task_yaml.read_text().replace("sh secret.check", "exec sleep 60"))
        with mock.patch.object(ab, "GRADE_TIMEOUT_S", 0.2):
            code, _ = self.run_main("--adapter-cmd", "true", "--arms", "vanilla")
        self.assertEqual(code, 0)
        self.assertFalse(self.records()[0]["pass"])

    def test_prompt_reaches_adapter(self):
        self.run_main("--adapter-cmd", 'printf "%s" "$AB_PROMPT" > got.txt; cp got.txt ' + str(self.tmp),
                      "--arms", "vanilla")
        self.assertEqual((self.tmp / "got.txt").read_text(), "Write 42 to answer.txt")


class TestBootstrap(unittest.TestCase):
    def test_bootstrap_is_deterministic_and_brackets_estimate(self):
        a = [True, True, False, True, True, False]
        b = [False, True, False, False, True, False]
        ci1 = rep.bootstrap_delta_ci(a, b)
        ci2 = rep.bootstrap_delta_ci(a, b)
        self.assertEqual(ci1, ci2)
        self.assertLessEqual(ci1[0], 2 / 6)
        self.assertGreaterEqual(ci1[1], 2 / 6)


class TestRunEnvironment(Sandbox):
    def test_each_run_gets_fresh_home_removed_afterwards(self):
        cmd = (f'ls -A "$AB_HOME" | wc -l | tr -d " " > {self.tmp}/n.txt; '
               f'echo "$AB_HOME" > {self.tmp}/home.txt; echo 42 > answer.txt')
        self.run_main("--adapter-cmd", cmd, "--arms", "vanilla")
        self.assertEqual((self.tmp / "n.txt").read_text().strip(), "0")
        home = Path((self.tmp / "home.txt").read_text().strip())
        self.assertTrue(str(home))
        self.assertFalse(home.exists())

    def test_adapter_stdin_is_closed(self):
        self.run_main("--adapter-cmd", "cat > /dev/null; echo 42 > answer.txt", "--arms", "vanilla")
        self.assertTrue(self.records()[0]["pass"])

    def test_adapter_default_model_is_used_and_recorded(self):
        cfg = yaml.safe_load(self.config.read_text())
        cfg["adapters"]["fake"] = {
            "command": f'printf "%s" "$AB_MODEL" > {self.tmp}/model.txt; echo 42 > answer.txt',
            "parser": "none", "default_model": "prov/model-x"}
        self.config.write_text(yaml.safe_dump(cfg))
        self.run_main("--adapter", "fake", "--arms", "vanilla")
        self.assertEqual((self.tmp / "model.txt").read_text(), "prov/model-x")
        report = yaml.safe_load(next(self.out.glob("AB-*.yaml")).read_text())
        self.assertEqual(report["model"], "prov/model-x")


class TestCli(Sandbox):
    def test_unknown_arm_exits_2(self):
        code, out = self.run_main("--arms", "nope")
        self.assertEqual(code, 2)
        self.assertIn("vanilla", out)

    def test_unknown_task_exits_2(self):
        code, _ = self.run_main("--tasks", "missing")
        self.assertEqual(code, 2)

    def test_dry_run_spends_nothing(self):
        marker = self.tmp / "ran.txt"
        code, out = self.run_main("--adapter-cmd", f"touch {marker}", "--dry-run")
        self.assertEqual(code, 0)
        self.assertFalse(marker.exists())
        self.assertIn("t-01", out)
        self.assertFalse(self.out.exists())

    def test_single_arm_has_no_delta(self):
        self.run_main("--adapter-cmd", "true", "--arms", "vanilla")
        report = yaml.safe_load(next(self.out.glob("AB-*.yaml")).read_text())
        self.assertIsNone(report["delta"])


class TestLiveRun(Sandbox):
    def live(self):
        return [json.loads(line) for line in (self.out / "ab-live.jsonl").read_text().splitlines()]

    def test_records_stream_with_sha_and_model(self):
        self.run_main("--adapter-cmd", "echo 42 > answer.txt", "--k", "2", "--model", "m-1")
        live = self.live()
        self.assertEqual(len(live), 4)
        self.assertTrue(all(r["bigpowers_sha"] and r["model"] == "m-1" for r in live))

    def test_runs_are_interleaved(self):
        self.run_main("--adapter-cmd", "echo 42 > answer.txt", "--k", "2")
        order = [(r["run"], r["arm"]) for r in self.live()]
        self.assertEqual(order, [(1, "vanilla"), (1, "bigpowers"), (2, "vanilla"), (2, "bigpowers")])

    def test_transcripts_are_saved(self):
        self.run_main("--adapter-cmd", "echo transcript-line; echo 42 > answer.txt", "--arms", "vanilla")
        traces = sorted((self.out / "traces").glob("*.jsonl.gz"))
        self.assertEqual([t.name for t in traces], ["t-01-vanilla-1.jsonl.gz"])
        self.assertIn("transcript-line", gzip.decompress(traces[0].read_bytes()).decode())


if __name__ == "__main__":
    unittest.main(verbosity=2)
