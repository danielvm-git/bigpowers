#!/usr/bin/env python3
# story: e58s01 e58s04
"""A/B eval configuration: tasks, arms (with an optional skill list) and adapters.
Split from ab-eval.py to keep both under the 300-line cap."""
from __future__ import annotations

from pathlib import Path

import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]


class ConfigError(Exception):
    pass


def load_yaml(path: Path) -> dict:
    if not path.is_file():
        raise ConfigError(f"missing file: {path}")
    return yaml.safe_load(path.read_text()) or {}


def load_tasks(tasks_dir: Path, wanted: list[str] | None) -> list[dict]:
    tasks = {}
    for task_yaml in sorted(tasks_dir.glob("*/task.yaml")):
        task = load_yaml(task_yaml)
        task["dir"] = task_yaml.parent
        tasks[task["id"]] = task
    if not wanted:
        return list(tasks.values())
    unknown = [t for t in wanted if t not in tasks]
    if unknown:
        raise ConfigError(f"unknown task(s) {unknown}; valid: {sorted(tasks)}")
    return [tasks[t] for t in wanted]


def pick(section: dict, names: list[str], kind: str) -> dict:
    unknown = [n for n in names if n not in section]
    if unknown:
        raise ConfigError(f"unknown {kind}(s) {unknown}; valid: {sorted(section)}")
    return {n: section[n] for n in names}


def read_skill_set(path: Path) -> list[str]:
    """Skill names from a --skills-file: one per line, `#` starts a comment."""
    if not path.is_file():
        raise ConfigError(f"missing file: {path}")
    names = [n for n in (line.split("#")[0].strip() for line in path.read_text().splitlines()) if n]
    unknown = [n for n in names if not (REPO_ROOT / "skills" / n / "SKILL.md").is_file()]
    if unknown or not names:
        raise ConfigError(f"{path}: " + (f"unknown skill(s) {unknown}" if unknown else "lists no skills"))
    return names


def arm_setups(config: dict, names: list[str], skills_file: Path | None) -> dict[str, str]:
    """Setup command per arm. The skill list is written into the command, so the report records it."""
    arms = pick(config.get("arms", {}), names, "arm")
    subset = [n for n, spec in arms.items() if spec.get("needs_skills_file")]
    if bool(subset) != bool(skills_file):
        raise ConfigError(f"arm(s) {subset} need --skills-file" if subset else "--skills-file: no chosen arm uses it")
    prefix = f"export AB_SKILLS={','.join(read_skill_set(skills_file))}; " if skills_file else ""
    return {n: (prefix if n in subset else "") + spec["setup"] for n, spec in arms.items()}


def resolve_adapter(config: dict, name: str, custom_cmd: str | None, parser: str | None) -> dict:
    if custom_cmd:
        return {"name": "custom", "command": custom_cmd, "parser": parser or "none"}
    adapter = dict(pick(config.get("adapters", {}), [name], "adapter")[name])
    adapter["name"] = name
    if parser:
        adapter["parser"] = parser
    return adapter
