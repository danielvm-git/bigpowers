# audit-ux walk method

<!-- DRAFT for owner review. How audit-ux plans, walks and records. Rules live in UX-RULES.md, proposals in UX-PATTERNS.md. -->

The agent walks and judges. Scripts repeat what the agent recorded and vary one thing at a time. The agent then triages every anomaly the scripts report. One example of each kind goes by hand; the rest goes by script.

## Order of work

1. Readiness check.
2. Plan, with budgets.
3. Owner approves the plan. HARD GATE: nothing runs before this approval.
4. Agent walks the happy paths. The driver records every step.
5. Machine passes replay the recording in the background, on a second scratch tenant.
6. Agent walks the unhappy samples by hand.
7. Agent triages the machine anomalies.
8. Agent matches proposal triggers against UX-PATTERNS.md.
9. Report.
10. Owner gives a verdict on each finding and each proposal.
11. Fixes and tests, in the repo's style.
12. Re-check of the affected steps and cases.
13. Close: no open P0, every P1 has a verdict, every item answered.

## Inputs

| Input | Source | When it is missing |
|---|---|---|
| Changed screens and acceptance criteria | The story diff and its task ledger | Stop and ask |
| Personas, 1 to 3 | `specs/product/PERSONAS.yaml` | Stop at the plan; offer a draft (see Personas) |
| Repo rules | Design system, CONVENTIONS, glossary, `ux-decisions.md` | Use the defaults in UX-RULES.md |
| Scratch tenants, role accounts, seed and reset commands | Repo config | Stop and ask; offer to write the seeder as a task |
| Never-trigger list | Repo config, plus every outbound action the walk finds | Treat issue, send, email and pay as never-trigger |
| Budgets | Repo config | 60 agent steps, 30 machine minutes |

## Personas

The walk needs a defined user. Every walkthrough question asks about that user.

- Read `specs/product/PERSONAS.yaml`. It MUST hold 1 to 3 personas.
- When the file is missing, stop at the plan step. Offer a draft built from repo evidence: product documents and the roles in the code.
- NEVER invent a persona silently. The owner approves the draft first.
- Pick one primary persona per story. Use a second persona only for a targeted check, for example a read-only walk.

| Persona field | Used for |
|---|---|
| `app_role` | Which test account the walk signs in with |
| `expertise` | How the agent answers the walkthrough questions |
| `volume`, `frequency` | Which data volumes matter; whether efficiency and bulk patterns apply |
| `device`, `context` | Which replay is primary: keyboard and desktop, or touch at 375 px |
| `top_tasks` | The happy paths |
| `tolerances`, `pains` | How proposals rank |

## Readiness check

Run it before the plan reaches the owner. It costs about a minute. It catches a broken setup before the owner spends attention on it.

- The app answers at the configured address.
- Sign-in works for every role the plan uses.
- The seed command fills the scratch tenant with 0 items, then 3. The reset command empties it again.
- The driver starts and records one step.

Name every outbound channel in the plan: tax authority, email, webhooks, payments. Read their targets from repo config, for example `NAV_MODE` and `EMAIL_PROVIDER`. This is a judgment line for the owner, not a mechanical gate. Dev machines hold test data and test access.

When any readiness item fails, stop and report it. NEVER present a plan on an unverified setup.

## Depth

The plan proposes a depth from the change type. The owner confirms it.

| Depth | Change type | Agent steps | Machine passes |
|---|---|---|---|
| full | A new screen or a new flow | 60 | All passes that apply |
| delta | Changed behaviour on an existing screen | 20 | Only the new elements, plus open items on the screen |
| delta | Machine minutes | 10 |  |

A delta run starts from the screen, not the story. Find every `*-ux-review.md` with the screen's
route template in `covered`. Only `verdict: pass` reports count as covered. Open findings from any
report on the screen carry over. The diff decides what is new: new fields, actions and states get
walked and fuzzed; everything else is listed as covered by its story. A change to shared code
(a form kit, validation, the API client) makes it a full run.
| waived | Copy, style or layout only, with no behaviour change | 0 | None; the plan records the reason |

## Budgets

- One agent step is one driver action, reading its result, and one note.
- A batch action counts as one step. Filling eight fields in one call is one step.
- Agent steps cost tokens and time. Machine passes cost machine time only. Each has its own cap.
- The plan shows planned totals against both caps.
- Over a cap, the plan lists ranked cuts. New screens and the persona's frequent tasks rank first. The owner picks: cut or extend.
- At the cap, the agent stops and asks. It NEVER exceeds a cap silently.
- When the happy path cannot finish, stop early. Report the blocking P0 at once. Every later step depends on it.

## Plan template

```
UX plan: <story id> <title>          depth: full | delta | waived
Budget   <n> agent steps / <m> machine minutes
Persona  primary <id> (<name>); secondary <id> for <check> | none
Screens  <route> (new | edited), ...
Safety   tenants <walk tenant> + <machine tenant>; reset after
         never press: <actions>
Outbound <channel> -> <target>, ...
Data     <entity> 0 / 3 / 300 (seed: <command>); states: <list>; roles: <list>

Agent walk                                          steps
  H1 <happy path>                                     <n>
  U1 <unhappy sample>                                 <n>
  V  look at volumes 0 / 3 / 300                      <n>
  R  <role> walks <path>                              <n>
  T  triage machine anomalies                         <n>
                                               total  <n> / <cap>

Machine passes                                  cases   minutes
  <pass> (<scope>)                               <n>     <n>
                                               total            <n> / <cap>

Not covered   <item>: <reason>
```

## The agent walk

- Walk as the primary persona.
- State the goal before each step.
- After each step, answer the four walkthrough questions. A "no" fails the step and becomes a finding.
- Read the text snapshot by default. Take a screenshot when the state changes, or when the look matters to the judgment.
- Record every action through the driver. The recording feeds the machine passes and the verify-work UAT script.
- Walk each outbound flow once, for real, against the test system. Watch the status sequence it shows, for example queued, sent, accepted.
- Note each proposal trigger at the step where it shows, with its XP ID.
- When a form opens, record its place (route or inline), field count, grouping and focus landing. Check X-FORM-10, X-FORM-11 and X-FORM-12 there.
- A parent selection with dependent fields gets one walk per option. Check X-FORM-13 on each branch.

The questions follow the cognitive walkthrough (NNG-CW).

| # | Walkthrough question | A "no" means |
|---|---|---|
| 1 | Will this persona try to do this step at all? | The step's purpose is unclear |
| 2 | Will the persona notice the control for it? | The control is hidden or hard to find |
| 3 | Will the persona connect the control with the goal? | The label or the icon misleads |
| 4 | After the action, will the persona see progress toward the goal? | The feedback is missing or unclear |

## Unhappy paths: three sources

Each source yields a list. The plan samples each list by hand. The machine passes cover the rest.

| Source | How to list it | Agent, by hand | Machine |
|---|---|---|---|
| User mistakes: input | Field types on the changed screens | One invalid submit per form | `fuzz`: every value class per field |
| User mistakes: order and interruption | The interruption list below | One, for example leaving a changed form | `flow`: every item |
| Business rules: errors | Error codes the recorded endpoints return: API spec, error catalogue in code | Writes one trigger recipe per code; walks the important ones | `recipe`: replays every recipe |
| Business rules: states | Status values in the code | Looks at each state's screen once | `state`: the action and state matrix |
| Business rules: roles | Roles in the code and in PERSONAS.yaml | One read-only walk | `role`: the happy path per role |
| System failures | Recorded API calls times the fault list | One server error and one timeout per screen | `fault`: every call times every fault |

| List | Items |
|---|---|
| Interruptions | Double submit; Back after submit; Refresh after submit; two tabs on one record; expired session mid-form; leaving a changed form; a bookmark opened while signed out; reload with filters set |
| Faults | 500, 503, timeout, offline, slow at 3 s, slow at 10 s, 401, 403, 404, 409, 422, 429, a garbled body |

Browser-level faults test how the screen handles an error answer. They NEVER prove that the backend sends the right error. develop-tdd tests own that. A failure inside the backend, such as an unreachable tax authority, needs a repo hook. List a missing hook under "Not covered".

### Error-code reconciliation

Every error code that the recorded endpoints can return gets one outcome in the report:

| Outcome | Meaning |
|---|---|
| Shown well | Reached; the message passes the X-ERR rules |
| Shown generically | Reached; the screen shows a generic or raw message. This is a finding |
| Not reachable here | No path from these screens reaches it. Note it, with the reason |

## Machine passes

Every pass replays the agent's recording. No pass invents its own path. The agent triages each anomaly into a finding, a duplicate or a non-issue, and records the reason.

The run gets a check-in every 5 minutes: process alive, `coverage.json` growing, no `error` pass and no burst of `SCRIPT` anomalies. A broken run stops at once. The agent re-plans instead of waiting for the cap.

| Pass | What it does | It reports an anomaly when | Needs |
|---|---|---|---|
| `fuzz` | Replays the happy path once per test value, one field at a time; other fields keep their recorded values | Server error, page error, input lost, value reads back changed, no message at the field, an injected script runs | Recording, test values |
| `flow` | Runs every interruption from the list above | A record count rises by two, data is lost, a changed form leaves without a warning, a save overwrites silently | Recording, a record count |
| `fault` | Answers each recorded API call with each fault from the list above | X-ERR-1 to X-ERR-5, X-ERR-13 or X-ERR-14 fails | Recording |
| `recipe` | Replays the agent's trigger recipes for business errors | The message is generic, misplaced or raw | Recipes |
| `volume` | Seeds 0, 3 and 300 records per list; measures and shoots each state | X-LIST rules fail; timings pass a threshold | Seed command |
| `odd` | Seeds records whose text fields hold test values; opens list, detail, search and export | Raw tokens show, rows break, values read back changed | Seed command, test values |
| `crawl` | Follows every link and allow-listed button on the new screens; opens unknown IDs | 4xx or 5xx, a console error, a dead end | Route list |
| `role` | Replays the happy path as each role | An action shows and then fails; a raw 403; a blank page | Role accounts |
| `state` | Seeds one record per status; lists the actions each one offers | A state offers an invalid action; a disabled action gives no reason | Seed command per status |
| `sibling` | Runs `flow` and `fault` on a sibling screen of the same kind; compares outcomes | Behaviour differs (X-WORD-2) | A sibling route |
| `kbd` | Replays the happy path with the keyboard alone | A step needs the pointer | Recording |
| `mobile` | Replays the happy path at 375 px with touch | A step cannot finish | Recording |
| `slow` | Repeats `volume` and the walk timings with the CPU four times slower and a slow network | X-SPEED or X-FB thresholds fail | None |
| `collate` | Seeds names that test locale sorting; compares the list order with the locale collator | The order differs | Seed command, locale |
| `log` | Reads the server log during every pass; maps each entry to a step by time | Errors, exceptions, slow requests | Log command |
| `effort` | Counts actions, fields, page loads and keystrokes per happy path | Evidence only; it feeds proposals | Recording |
| `words` | Compares labels and messages with the glossary; flags other-language strings | A term differs from the glossary, or a string is in another language | Glossary |

### Error checks after every failure

These run after each injected or triggered failure, by script and by hand:

1. Something visible changes within 1 s (X-ERR-1).
2. No spinner runs past 10 s without progress and a cancel (X-ERR-2).
3. No success message, success page or new row appears (X-ERR-3).
4. Every field keeps its value (X-SAFE-1).
5. The submit control works again, and a retry creates one record (X-ERR-4, X-ONCE-3).
6. No raw technical text shows (X-ERR-5).
7. The error reaches assistive technology, and focus moves to the summary or the first invalid field (X-ERR-8, X-ERR-9).

The agent judges what scripts cannot:

- Does the message say what happened and what to do next?
- Are its language and tone right?
- Can the user tell a temporary failure from a permanent one?

## Test values

`fixtures/test-values.json` holds the values for `fuzz` and `odd`.

- Values group by field type: text, number, money, date, email, phone, identifier, search, free text.
- Locale groups add local formats. The `hu` group covers numbers, money, dates, collation names, tax numbers and postcodes.
- Each value carries an `expect`: `accept`, `reject` or `either`.
- `either` means the screen accepts the value or rejects it with a message at the field. A crash, a silent change or a lost input fails in every case.
- The repo config overrides `expect` per field. A repo rule wins over the default.
- Generator entries such as `{"gen": "repeat", "char": "a", "n": 256}` expand at run time.
- Seeded contact data uses reserved domains only: `example.com`, `example.org`, `.test`.

## Safety

- Walk only on scratch tenants. Machine passes use a second tenant, because fuzzed records change the lists that the agent reads.
- Reset both tenants after the run.
- Scripts NEVER press outbound or never-trigger actions. They stop at save or at draft.
- The agent walks each outbound flow once, against the test system.
- Injection strings run only against the repo's own application.

## Evidence

- Each finding carries its steps, its persona, and a Playwright trace. The owner replays the trace with `npx playwright show-trace <file>`.
- Screenshots and traces go to a gitignored folder. The report links them by path.
- Each finding carries a replay command for its machine case.
- Proposals cite the effort counts behind their gain.

## Coverage record

The report MUST include:

- A matrix of each screen against each unhappy source: walked, replayed, or not covered with the reason.
- The error-code reconciliation.
- A "Not walked (why)" list: cuts, missing hooks, missing seeds.
- An "Out of scope" list: real user testing, a full screen-reader walk, tenant isolation and authorisation (security-review), API fuzzing.

## Re-check after fixes

- Re-run the machine cases that failed, plus every pass that the fix touches.
- The agent re-walks only the steps that the fix touches.
- Reuse the plan file. The owner re-approves only when the scope changes.

## Decisions log

The repo keeps `ux-decisions.md`. The template lives in `templates/ux-decisions.md`.

- Read the log before proposing anything.
- Record each owner verdict on a proposal: do now, backlog, or reject with the reason.
- NEVER propose a rejected pattern again for the same scope.
- When the owner accepts one pattern in two stories, propose it as a house rule.

## Outputs

| File | Content |
|---|---|
| `specs/verifications/eNNsYY-ux-plan.md` | The approved plan |
| `specs/verifications/eNNsYY-ux-review.md` | Findings, proposals, coverage, verdicts |
| Recording | The driver steps of each happy path; the source of the verify-work UAT script |
| Traces and screenshots | Gitignored evidence, linked from the report |
