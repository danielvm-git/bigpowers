#!/usr/bin/env python3
# story: e58s01 e58s02 e58s03 e58s07 e58s11
"""tests/test_ab_tasks.py — every shipped A/B task is calibrated: its fixture fails, its reference
solution passes, its prompt never names bigpowers, and its grade command uses file globs. Scored tasks give the fixture
partial credit and the solution full credit.

Run: python3 tests/test_ab_tasks.py
Split from test_ab_eval.py (300-line cap).
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_ab_eval import REPO_ROOT, met  # noqa: E402


@unittest.skipUnless(shutil.which("node"), "node is needed for the starter tasks")
class TestStarterTasks(unittest.TestCase):
    """Each shipped task must fail as given and pass with its reference solution."""

    TASKS = REPO_ROOT / "specs" / "benchmarks" / "ab" / "tasks"

    def grade_copy(self, task_dir: Path, with_solution: bool,
                   env: dict | None = None) -> tuple[bool, float | None, str]:
        task = yaml.safe_load((task_dir / "task.yaml").read_text())
        work = Path(tempfile.mkdtemp(prefix="ab-starter-"))
        try:
            shutil.copytree(task_dir / "fixture", work, dirs_exist_ok=True)
            if with_solution:
                shutil.copytree(task_dir / "solution", work, dirs_exist_ok=True)
            shutil.copytree(task_dir / "hidden", work, dirs_exist_ok=True)
            run = lambda cmd: subprocess.run(["bash", "-c", cmd], cwd=work, env=env,
                                             capture_output=True, text=True)
            graded = run(task["grade"])
            score = met.tap_score(run(task["score"]).stdout) if task.get("score") else None
            return graded.returncode == 0, score, (graded.stdout + graded.stderr)[-2000:]
        finally:
            shutil.rmtree(work, ignore_errors=True)

    def test_eight_tasks_ship(self):
        self.assertGreaterEqual(len(list(self.TASKS.glob("*/task.yaml"))), 8)

    def test_fixture_fails_and_solution_passes(self):
        dirs = [t.parent for t in sorted(self.TASKS.glob("*/task.yaml"))]
        with ThreadPoolExecutor(4) as pool:
            fixtures = list(pool.map(lambda d: self.grade_copy(d, with_solution=False), dirs))
            solutions = list(pool.map(lambda d: self.grade_copy(d, with_solution=True), dirs))
        for task_dir, fixture, solution in zip(dirs, fixtures, solutions):
            with self.subTest(task=task_dir.name):
                self.assertFalse(fixture[0])
                self.assertTrue(solution[0], solution[2])
                if fixture[1] is not None:
                    self.assertLess(fixture[1], 1.0)
                    self.assertEqual(solution[1], 1.0)

    def test_solutions_pass_on_a_hostile_clock(self):
        """BUG-2026-11-03-story-verify-e58-eval-flake: ab-07 failed a right solution when two timers
        measured 299 ms instead of 300. A grade must not depend on how busy the machine is."""
        preload = (REPO_ROOT / "tests" / "fixtures" / "ab-hostile-clock.mjs").as_uri()
        cases = [(next(self.TASKS.glob(f"{task}-*")), clock)
                 for task in ("ab-04", "ab-07", "ab-08") for clock in ("early", "stall", "slow")]

        def grade(case):
            env = {**os.environ, "NODE_OPTIONS": f"--import={preload}", "AB_CLOCK": case[1]}
            return self.grade_copy(case[0], with_solution=True, env=env)

        with ThreadPoolExecutor(4) as pool:
            results = list(pool.map(grade, cases))
        for (task_dir, clock), result in zip(cases, results):
            with self.subTest(task=task_dir.name, clock=clock):
                self.assertTrue(result[0], result[2])

    def test_every_hard_task_has_a_hidden_only_score(self):
        for task_yaml in self.TASKS.glob("*/task.yaml"):
            task = yaml.safe_load(task_yaml.read_text())
            if int(task["id"].split("-")[1]) < 9:
                continue
            with self.subTest(task=task["id"]):
                self.assertIn("test-hidden", task["score"])
                self.assertNotRegex(task["score"], r"(^|\s)test/")

    def test_prompts_never_name_bigpowers(self):
        for task_yaml in self.TASKS.glob("*/task.yaml"):
            self.assertNotIn("bigpowers", yaml.safe_load(task_yaml.read_text())["prompt"].lower())

    def test_fixture_test_scripts_never_pass_a_bare_directory(self):
        """`npm test` must work in every fixture: a `node --test test/` script fails on node 24, and
        agents then spend the run repairing the harness (found by e58s09 waste metrics)."""
        for package in self.TASKS.glob("*/fixture/package.json"):
            with self.subTest(task=package.parent.parent.name):
                script = json.loads(package.read_text()).get("scripts", {}).get("test", "")
                self.assertNotRegex(script, r"--test\s+\S*/(\s|$)", script)

    def test_grade_commands_never_pass_a_bare_directory(self):
        """`node --test test/` exits 1 on node 24 (it resolves the directory as a module path), so
        such a task can never pass however good the solution is, while a hidden-only `score`
        command still looks healthy (BUG found in e58s07: ab-11 and ab-13 read pass=0 forever)."""
        for task_yaml in self.TASKS.glob("*/task.yaml"):
            with self.subTest(task=task_yaml.parent.name):
                for token in yaml.safe_load(task_yaml.read_text())["grade"].split():
                    self.assertNotIn(token.rstrip("/"), ("test", "test-hidden"),
                                     f"{task_yaml.parent.name} grades a directory, not a glob")


if __name__ == "__main__":
    unittest.main(verbosity=1)
