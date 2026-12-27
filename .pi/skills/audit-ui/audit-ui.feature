Feature: audit-ui reviews and iterates the UI a story built

  Background:
    Given develop-tdd has finished the active story
    And specs/tech-architecture/ui-review.yaml describes the design sources and how to render the app

  Scenario: A story with no UI change is waived
    Given the story diff touches no file under ui_paths
    When audit-ui runs
    Then the report front block says "verdict: waived"
    And state.yaml handoff.next_skill is verify-work

  Scenario: Code checks read only the added lines
    Given the diff adds a raw colour literal to a component and one to its test file
    When scan-diff.sh runs against the merge-base
    Then exactly one U-CLR-3 candidate is reported, for the component line

  Scenario: The rendered probe finds text painted under another element
    Given a changed route where a box covers a paragraph at 375px
    When probe-ui.mjs renders the route at 375px
    Then probe.json holds a U-VIS-1 finding at P0 naming the paragraph and the covering box

  Scenario: The app cannot be rendered
    Given the app does not answer at render.base_url
    When audit-ui reaches the rendered checks
    Then audit-ui stops and asks the owner to start the app
    And no verdict is written

  Scenario: No edit before the owner's verdicts
    Given the report lists findings
    When the owner has not yet given verdicts
    Then audit-ui changes no product file

  Scenario: Accepted findings become tasks and tests in the repo's style
    Given the owner accepts a P1 finding about a missing empty state
    When audit-ui fixes it
    Then eNNsYY-tasks.yaml holds a task citing the finding ID with a verify command
    And a test-only RED commit precedes the fix commit
    And the new test sits beside the nearest existing test and copies its style

  Scenario: A fix round must not drop wiring
    Given round 1 recorded the protected inventory
    When a later round removes a link that no accepted finding names
    Then probe-ui.mjs --compare reports U-KEEP-1 at P0

  Scenario: An open P0 blocks the hand-off
    Given a P0 finding is neither fixed nor dismissed
    When audit-ui tries to close
    Then handoff.next_skill is not set to verify-work
    And verify-work blocks while the report front block shows an open P0
