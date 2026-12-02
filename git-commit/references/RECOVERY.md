# Recovery

## Hook failure

No commit happened; history is as it was.

1. Read the error, fix the cause, re-stage the exact files, check with `bin/git-add-hunks.js --review --staged`, and commit again. `--amend` has nothing to amend here.
2. A formatter that leaves files unstaged: re-add those exact files, check the index, commit again. Changes outside the planned commit become a separate `style` commit.
3. After two honest tries, stop. Leave the work staged and report the exact error.

## Failed repo check

Leave history alone. Report the failure with a proposed `fix` commit and stop before pushing.
