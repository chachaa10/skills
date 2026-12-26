# Recovery

## Hook failure

No commit happened; history is unchanged.

1. Read the error, fix the cause, re-stage the exact files, confirm with `bin/bach review --staged`, and commit again. `--amend` has nothing to amend.
2. Formatter left files unstaged: re-add those exact files, check the index, and commit again. Changes outside the plan become a separate `style` commit.
3. After two honest tries, stop; leave the work staged and report the exact error.

## Failed repo check

Leave history alone. Report the failure with a proposed `fix` commit and stop before pushing.
