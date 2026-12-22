#!/usr/bin/env python3
# story: e58s04
"""tests/test_ab_ablation.py — skill subsets (--skills-file), seed-only arm, per-arm deltas.

Run: python3 tests/test_ab_ablation.py
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_ab_eval import REPO_ROOT, Sandbox, rep  # noqa: E402

ARM_SCRIPT = REPO_ROOT / "scripts" / "lib" / "ab-arm-bigpowers.sh"


class TestArmSetup(unittest.TestCase):
    def setup_arm(self, **env):
        work = Path(tempfile.mkdtemp(prefix="ab-arm-"))
        self.addCleanup(shutil.rmtree, work, ignore_errors=True)
        full_env = {**os.environ, "AB_BP_ROOT": str(REPO_ROOT), **env}
        subprocess.run(["bash", str(ARM_SCRIPT)], cwd=work, env=full_env, check=True, capture_output=True)
        return work

    def skills(self, work, folder):
        path = work / folder / "skills"
        return sorted(p.name for p in path.iterdir()) if path.is_dir() else []

    def test_default_installs_every_skill_and_the_seed(self):
        work = self.setup_arm()
        self.assertEqual(len(self.skills(work, ".agents")), len(list((REPO_ROOT / "skills").glob("*/"))))
        self.assertTrue((work / "AGENTS.md").is_file())
        self.assertTrue((work / "scripts").is_dir())

    def test_skill_subset(self):
        work = self.setup_arm(AB_BP_SKILLS="develop-tdd,verify-work")
        self.assertEqual(self.skills(work, ".agents"), ["develop-tdd", "verify-work"])
        self.assertEqual(self.skills(work, ".claude"), ["develop-tdd", "verify-work"])
        self.assertTrue((work / "scripts").is_dir())

    def test_unknown_skill_fails_setup(self):
        with self.assertRaises(subprocess.CalledProcessError):
            self.setup_arm(AB_BP_SKILLS="no-such-skill")

    def test_seed_only(self):
        work = self.setup_arm(AB_BP_SKILLS="none")
        self.assertTrue((work / "AGENTS.md").is_file())
        self.assertEqual(self.skills(work, ".agents"), [])
        self.assertFalse((work / "scripts").exists())

    def test_empty_list_fails_setup(self):
        with self.assertRaises(subprocess.CalledProcessError):
            self.setup_arm(AB_BP_SKILLS="")

    def test_scripts_hide_the_eval_and_run(self):
        scripts = self.setup_arm(AB_BP_SKILLS="verify-work") / "scripts"
        names = [str(p.relative_to(scripts)) for p in scripts.rglob("*")]
        eval_files = [n for n in names if re.search(r"^(test-|golden-g)|(^|/)(ab[-_]|run-ab-)", n)]
        self.assertEqual(eval_files, [])
        res = subprocess.run(["node", str(scripts / "lib" / "bp-yaml.js"), "parse", str(REPO_ROOT / "specs/state.yaml")],
                             capture_output=True, text=True, cwd=scripts.parent)
        self.assertEqual(res.returncode, 0, res.stderr)


class TestSkillsFile(Sandbox):
    """--skills-file: the cut-catalog arm next to vanilla and the full catalog (epic e56)."""

    CONFIG = REPO_ROOT / "specs" / "benchmarks" / "ab" / "config.yaml"
    LIST_SKILLS = 'ls .agents/skills 2>/dev/null | tr "\\n" ","  > {tmp}/$(ls .agents/skills 2>/dev/null | wc -l | tr -d " ")'

    def run_arms(self, arms, names=None):
        extra = []
        if names is not None:
            skills = self.tmp / "set.txt"
            skills.write_text(names)
            extra = ["--skills-file", str(skills)]
        return self.run_main("--config", str(self.CONFIG), "--arms", arms, "--k", "1", *extra,
                             "--adapter-cmd", self.LIST_SKILLS.format(tmp=self.tmp))

    def test_subset_arm_gets_exactly_the_listed_skills(self):
        code, out = self.run_arms("vanilla,bigpowers,bp-subset", "# cut catalog\nfix-bug  # keep\n\nplan-work\n")
        self.assertEqual(code, 0, out)
        self.assertEqual((self.tmp / "2").read_text(), "fix-bug,plan-work,")
        full = len(list((REPO_ROOT / "skills").glob("*/")))
        self.assertTrue((self.tmp / str(full)).is_file(), "the bigpowers arm keeps every skill")
        self.assertTrue((self.tmp / "0").is_file(), "vanilla has no skills")
        report = yaml.safe_load(next(self.out.glob("AB-*.yaml")).read_text())
        self.assertIn("fix-bug,plan-work", report["arm_setup"]["bp-subset"])
        self.assertEqual(sorted(report["deltas_vs_vanilla"]), ["bigpowers", "bp-subset"])
        self.assertEqual(sorted(report["deltas_vs_bigpowers"]), ["bp-subset"])

    def test_config_errors_come_before_any_run(self):
        for arms, names, want in [("bp-subset", None, "need --skills-file"),
                                  ("bigpowers", "fix-bug\n", "no chosen arm uses it"),
                                  ("bp-subset", "no-such-skill\n", "no-such-skill"),
                                  ("bp-subset", "# nothing\n", "lists no skills")]:
            with self.subTest(arms=arms, names=names):
                code, out = self.run_arms(arms, names)
                self.assertEqual(code, 2)
                self.assertIn(want, out)
                self.assertFalse(self.out.exists())


class TestDeltasVsVanilla(unittest.TestCase):
    def rec(self, arm, passed, score=None):
        return {"arm": arm, "task": "t", "pass": passed, "score": score, "tampered": False, "agent_error": False,
                "cost_usd": 0.01, "input_tokens": None, "output_tokens": None, "turns": None,
                "duration_s": 1.0, "diff_lines": 1}

    def test_every_arm_gets_a_delta(self):
        records = [self.rec("vanilla", False, 0.5), self.rec("vanilla", True, 1.0),
                   self.rec("bigpowers", True, 1.0), self.rec("bigpowers", True, 1.0),
                   self.rec("bp-seed", False, 0.5), self.rec("bp-seed", False, 0.5)]
        result = rep.aggregate(records, ["vanilla", "bigpowers", "bp-seed"], ["t"])
        deltas = result["deltas_vs_vanilla"]
        self.assertEqual(sorted(deltas), ["bigpowers", "bp-seed"])
        self.assertEqual(deltas["bigpowers"]["pass_rate"], 0.5)
        self.assertEqual(deltas["bp-seed"]["pass_rate"], -0.5)
        self.assertEqual(deltas["bp-seed"]["score"], -0.25)
        self.assertEqual(len(deltas["bp-seed"]["ci95"]), 2)
        self.assertEqual(result["delta"], deltas["bigpowers"])

    def test_no_vanilla_means_no_deltas(self):
        result = rep.aggregate([self.rec("bigpowers", True)], ["bigpowers"], ["t"])
        self.assertEqual(result["deltas_vs_vanilla"], {})


if __name__ == "__main__":
    unittest.main(verbosity=1)
