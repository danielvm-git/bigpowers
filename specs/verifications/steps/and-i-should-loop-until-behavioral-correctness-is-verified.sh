#!/usr/bin/env bash
# And I should loop until behavioral correctness is verified
# Evidence: fix-bug loop-until-all-green rule; build-epic --execute behavioral correctness note
if grep -qi "return to step 1" skills/fix-bug/REFERENCE-prove.md \
   && grep -qi "behavioral correctness" skills/build-epic/REFERENCE-execute.md; then
  exit 0
fi
echo "No evidence of loop-until-correct discipline in fix-bug or build-epic --execute"
exit 1
