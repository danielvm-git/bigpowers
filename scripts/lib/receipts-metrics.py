# story: e83s03 e96s05
"""The metrics section of receipts.json: measured and estimated rows only.

Rows marked `source: backfilled`, or with no source, are left out and counted.
Merge rows come from the `metrics` branch (scripts/record-at-merge.sh).
"""
import datetime
import json
import os
import statistics
import subprocess
import sys

COMMAND = 'specs/metrics/cycle-times.yaml + metrics:specs/metrics/merge-ledger.jsonl'
LEDGER_PATH = 'specs/metrics/merge-ledger.jsonl'
STALE_DAYS = 30
FETCH_TIMEOUT_SECONDS = 30


def warn(message):
    print(f'build-receipts: {message}', file=sys.stderr)


def merge_rows(root):
    """RECEIPTS_MERGE_LEDGER names a file; otherwise read origin's metrics branch."""
    path = os.environ.get('RECEIPTS_MERGE_LEDGER')
    if path is not None:
        text = open(path).read() if os.path.isfile(path) else ''
    else:
        env = {**os.environ, 'GIT_TERMINAL_PROMPT': '0'}
        git = ['git', '-C', root]
        try:
            subprocess.run(git + ['fetch', '-q', '--depth=1', 'origin', 'metrics'], env=env,
                           capture_output=True, check=True, timeout=FETCH_TIMEOUT_SECONDS)
            text = subprocess.run(git + ['show', f'FETCH_HEAD:{LEDGER_PATH}'],
                                  capture_output=True, check=True, text=True).stdout
        except (subprocess.SubprocessError, OSError):
            warn('no merge ledger on origin/metrics')
            text = ''
    return [json.loads(line) for line in text.splitlines() if line.strip()]


def ledger_rows(root):
    path = os.path.join(root, 'specs/metrics/cycle-times.yaml')
    if not os.path.isfile(path):
        return []
    import yaml
    with open(path) as handle:
        return (yaml.safe_load(handle) or {}).get('stories') or []


def parse_time(value):
    try:
        parsed = datetime.datetime.fromisoformat(str(value).replace('Z', '+00:00'))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=datetime.timezone.utc)


def usable(rows):
    """Split into (counted, number left out)."""
    counted, excluded = [], 0
    for row in rows:
        if row.get('source') in (None, '', 'backfilled'):
            excluded += 1
            continue
        try:
            row = {**row, '_minutes': float(row.get('cycle_minutes') or 0), '_bcps': int(row.get('bcps') or 0)}
        except (TypeError, ValueError):
            warn(f'skipping ledger row {row.get("id")}: bad number')
            excluded += 1
            continue
        counted.append(row)
    return counted, excluded


def merged_summary(rows):
    leads = [r['lead_time_minutes'] for r in rows if r.get('lead_time_minutes') is not None]
    rework = [r['rework_commits'] for r in rows if r.get('rework_commits') is not None]
    # Gate failures belong to the pull request, so a PR with two stories counts once.
    by_pr = {r['pr']: r['gate_failures'] for r in rows if r.get('gate_failures') is not None}
    return {
        'story_count': len(rows),
        'median_lead_time_minutes': statistics.median(leads) if leads else None,
        'rework_commits': sum(rework) if rework else None,
        'gate_failures': sum(sum(g.values()) for g in by_pr.values()) if by_pr else None,
    }


def value_and_label(ledger, merged):
    known = {r.get('id') for r in ledger}
    extra = [r for r in merged if r['story'] not in known]
    ids = known | {r['story'] for r in extra}
    measured = sum(r.get('source') == 'measured' for r in ledger) + len({r['story'] for r in extra})
    total = len(ledger) + len({r['story'] for r in extra})
    breakdown = {'measured': measured, 'estimated': total - measured, 'backfilled': 0}
    ends = [t for t in [parse_time(r.get('end')) for r in ledger]
            + [parse_time(r.get('merged_at')) for r in merged] if t]
    last = max(ends) if ends else None
    days = (datetime.datetime.now(datetime.timezone.utc) - last).days if last else None
    stale = days is None or days > STALE_DAYS
    if stale:
        warn(f'WARNING cycle-time ledger is stale (last entry {last.isoformat() if last else None})')
    value = {
        'story_count': total if ids else 0,
        'total_effort_hours': round(sum(r['_minutes'] for r in ledger) / 60, 1),
        'total_bcps': sum(r['_bcps'] for r in ledger),
        'source_breakdown': breakdown,
        'merged': merged_summary(merged),
        'last_entry': last.isoformat() if last else None,
        'stale_days': days,
        'stale': stale,
    }
    label = 'measured' if measured == total else 'mixed' if measured else 'estimated'
    return value, label


def section(root, timestamp):
    base = {'generated_at': timestamp, 'command': COMMAND}
    try:
        ledger, excluded = usable(ledger_rows(root))
        merged, excluded_merged = usable(merge_rows(root))
        base['excluded_rows'] = excluded + excluded_merged
        if not ledger and not merged:
            return {**base, 'source': 'absent'}
        value, label = value_and_label(ledger, merged)
        return {**base, 'value': value, 'source': label}
    except Exception as error:  # a broken ledger must not break the site build
        warn(f'metrics error: {error}')
        return {**base, 'source': 'absent'}
