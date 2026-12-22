#!/usr/bin/env python3
# story: e58s01 e58s03 e58s06
"""A/B eval adapter output parsers: turn an agent CLI's stdout into cost, token and turn counts.

pi-json   one event per line (pi -p --mode json); assistant message_end carries usage + cost
none      no metrics

tap_score reads `node --test` summaries for a task's partial-credit score (e58s03).
"""
from __future__ import annotations

import json
import re


def empty_metrics() -> dict:
    return {"cost_usd": None, "input_tokens": None, "output_tokens": None, "turns": None,
            "agent_reported_error": None}


def json_lines(stdout: str) -> list[dict]:
    events = []
    for line in stdout.strip().splitlines():
        try:
            obj = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(obj, dict):
            events.append(obj)
    return events


def parse_metrics(parser: str, stdout: str) -> dict:
    if parser == "pi-json":
        return parse_pi_json(stdout)
    return empty_metrics()


def parse_pi_json(stdout: str) -> dict:
    metrics = empty_metrics()
    events = json_lines(stdout)
    replies = [e["message"] for e in events if e.get("type") == "message_end"
               and (e.get("message") or {}).get("role") == "assistant"]
    if not replies:
        return metrics
    aborted = any(e.get("type") == "agent_settled" and e.get("aborted") for e in events)
    cost = inputs = outputs = 0.0
    for msg in replies:
        usage = msg.get("usage") or {}
        cost += (usage.get("cost") or {}).get("total") or 0
        inputs += usage.get("input", 0) + usage.get("cacheRead", 0) + usage.get("cacheWrite", 0)
        outputs += usage.get("output", 0)
    errored = aborted or any(m.get("stopReason") in ("error", "aborted") for m in replies)
    metrics.update({"cost_usd": round(cost, 6), "input_tokens": int(inputs), "output_tokens": int(outputs),
                    "turns": len(replies), "agent_reported_error": errored})
    return metrics


def tap_score(stdout: str) -> float | None:
    """Share of tests passing over every TAP summary (`node --test --test-reporter=tap`: piped
    output is the spec reporter otherwise). Cancelled tests (timeouts) count as failed."""
    passed = sum(int(n) for n in re.findall(r"^# pass (\d+)", stdout, re.M))
    failed = sum(int(n) for n in re.findall(r"^# (?:fail|cancelled) (\d+)", stdout, re.M))
    return round(passed / (passed + failed), 4) if passed + failed else None


def tap_failures(stdout: str) -> int:
    return sum(int(n) for n in re.findall(r"^# (?:fail|cancelled) (\d+)", stdout, re.M))


def tap_failed_names(stdout: str) -> list[str]:
    return [m.strip() for m in re.findall(r"^not ok \d+ - (.+)$", stdout, re.M)]
