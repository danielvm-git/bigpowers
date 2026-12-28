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

  Scenario: Missing personas stop the plan
    Given specs/product/PERSONAS.yaml does not exist
    When audit-ux prepares the plan
    Then it drafts 1 to 3 personas from the product documents and the roles in the code
    And it writes the file only after the owner approves the draft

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
    Given the machine budget is 15 minutes
    When the passes reach 15 minutes
    Then the remaining passes report "cut"
    And the report lists them under "Not walked (why)"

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

  Scenario: An open P0 blocks the hand-off
    Given a P0 finding has no fix and no dismissal
    When audit-ux tries to close
    Then the report keeps "verdict: open"
    And the hand-off to audit-ui does not happen
