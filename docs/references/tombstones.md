# story: e53s02 e84s01 e56s02
# Tombstone Aliases

A retired skill name keeps working through a stub until version 3.0.0, and for at least 60 days.

## Mechanism

1. Move what is worth keeping out of the old folder, then run one of:
   - `bash scripts/tombstone-skill.sh <old> <new-skill>` for a merge or rename.
   - `bash scripts/tombstone-skill.sh <old> --script <path>` when a script does the job.
   - `bash scripts/tombstone-skill.sh <old> --rule <doc.md#anchor>` when it is a rule.
   - `bash scripts/tombstone-skill.sh <old> --removed` when nothing replaces it.

   Add `--prune` to delete the folder's other files. The stub keeps every story tag of the folder
   and sets `disable-model-invocation: true`, so hosts that honor it do not list it to the model.
2. Run `bash scripts/validate-tombstones.sh`. It checks that each stub and its target exist, and
   flags a stub as expired after the next major version once 60 days have passed.
3. A stub is not a skill: the counts, the index, the lockfile and the verify run skip it.

## Rejected Names

A skill name must be bare kebab-case (`^[a-z][a-z0-9-]*$`). A script or rule target must be a
file inside the repository. The script refuses anything else before touching the filesystem.
