# story: e84s01
# File-Size Exceptions

The 300-line file cap exists to ensure files fit in a single agent context window. The following files are documented exceptions:

| File | Lines | Rationale | Review date |
|------|-------|-----------|-------------|
| `scripts/audit-compliance.sh` | 300 | Gherkin harness with embedded judge logic and waiver subsystem; splitting judge loop from reporting requires fragile state-passing. At 300-line cap; monitor. | 2026-10-01 |

**Historical note:** `scripts/trace-stories.sh` is a thin orchestrator delegating to `scripts/lib/trace-stories.js`, which renders through `trace-render.js` (both Node, both under the cap). The older Python engine (`trace-stories.py`, and the unused `trace-matrix.py` / `trace_renderer.py` split) was removed in the Node port (BUG-2026-12-08-tier1-scripts-need-python). Prior exception rows were removed as everything is under the 300-line cap.

Any new exception requires an entry in this table with rationale and a review date.
