Feature: audit-ux walks and stress-tests the screens a story built
  As the owner of a product
  I want the built screens walked as a user would, with scripts multiplying each step
  So that broken flows, lost data and missed improvements surface before verify-work

  Scenario: A story that changed no user-facing behaviour is waived
    Given the active story changed only copy or styles
    When audit-ux runs
    Then the report says "verdict: waived" with the reason
    And the hand-off goes to audit-ui without a walk

  Scenario: Nothing runs before the plan is approved
    Given a story that adds a new screen
    When audit-ux has written the UX plan
    Then it presents the plan with its budgets, persona, safety and not-covered list
    And it starts no driver, seed or replay until the owner approves

  Scenario: Missing setup stops the story audit
    Given ui-review.yaml has no setup marker
    When audit-ux runs on a story
    Then it stops and points to references/SETUP.md
    And it drafts no personas, config or sign-in commands

  Scenario: Setup creates the repo groundwork once
    Given a repo with no ui-review.yaml and no PERSONAS.yaml
    When the owner runs the setup checklist in references/SETUP.md
    Then the config, 1 to 3 approved personas and the decisions log exist
    And the readiness proof passes and the file says "status: done" 

  Scenario: A broken setup stops before the plan
    Given the seed command fails on the scratch tenant
    When audit-ux runs the readiness check
    Then it stops and reports the failing command, its output and a remedy

  Scenario: Scripts never press outbound controls
    Given the never-trigger list holds "Issue"
    And the recording holds a path that presses "Issue"
    When replay.mjs replays that path
    Then the replay stops before the "Issue" step
    And the agent walks the issue flow once by hand on the test system

  Scenario: A budget cap stops the run
    Given the machine budget is 30 minutes
    When the passes reach 30 minutes
    Then the remaining passes report "cut"
    And the report lists them under "Not walked (why)"

  Scenario: A delta run covers only new elements of a screen
    Given a screen with a previous report at verdict pass
    And the story adds one field to that screen
    When audit-ux plans the run
    Then the plan walks only the new field and its neighbours
    And the report lists the rest as covered by the earlier story

  Scenario: A machine run is checked every 5 minutes
    Given replay.mjs runs in the background
    When 5 minutes pass
    Then the agent confirms the process runs, coverage grows and no pass errored
    And a broken run stops at once instead of waiting for the cap

  Scenario: A lost input on a server error is a P0 finding
    Given the save request answers 500
    When the fault pass runs the error checks
    Then a cleared field raises an X-SAFE-1 anomaly with a trace
    And the agent records it as a P0 finding after triage

  Scenario: A missing seeder leaves its passes uncovered, not failed
    Given the config names no seed command
    When the machine passes run
    Then volume, odd, state and collate report "skipped" with the reason
    And the plan offers the seeder as a separate story

  Scenario: Proposals need walk evidence and respect past verdicts
    Given the decisions log rejects "save and new" for "/clients/new"
    And the walk created three clients in a row
    When audit-ux matches proposal triggers
    Then it does not propose "save and new" for "/clients/new" again

  Scenario: An open P0 or a verdict-less P1 blocks the hand-off
    Given a P0 finding has no fix and no dismissal
    Or a P1 finding has no verdict
    When audit-ux tries to close
    Then the report keeps "verdict: open"
    And the hand-off to audit-ui does not happen
