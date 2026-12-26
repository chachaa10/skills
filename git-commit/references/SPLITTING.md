# Splitting

Split by reason; each commit must build and pass on its own.

- Refactors and fixes before features.
- Tests for the code in this change ride with it; tests for existing code are a `test` commit.
- A rename commits alone, with no content edit mixed in.
- A lockfile rides with the dependency change that caused it.
- Formatting or mass whitespace and line-ending churn is a `style` commit; warn when the churn looks accidental.
- A submodule pointer, a chmod, a symlink change, and a large or binary file each get their own commit; warn on the large or binary one.
- Generated output in the user's repo stays out: suggest the `.gitignore` line and a `chore(git): ignore build output` commit. `git-commit/bin/bach` is an intentional committed-binary exception.

## One file, several reasons

List hunks with `bin/bach add --list <path>`, then stage with `bin/bach add --hunks <path> 1 3` (or `all`, `N-M`). Re-run `--list` after each commit; hunk numbers are relative to the current unstaged diff.

For a line-level split, `bin/bach diff --format lines --path <path>` lists patch lines with stable IDs; `bin/bach add --lines <path> ID...` stages them (`--dry-run` previews). See the Rules in [`../SKILL.md`](../SKILL.md) for ID and position stability. Duplicate lines get `#2`, `#3` suffixes; stage all copies together.

Fallback for a split `bach` cannot express (keep patch files in `/tmp`, out of the conversation):

1. `git diff -U0 --inter-hunk-context=0 <path> > /tmp/p.patch`
2. `awk 'NR>=A && NR<=B' /tmp/p.patch > /tmp/sel.patch` (keep the `@@` hunk header)
3. `git apply --cached --recount --unidiff-zero /tmp/sel.patch`
4. `rm -f /tmp/p.patch /tmp/sel.patch`

New files usually hold one reason; stage them whole. For two reasons, trim the diff with the patch method.

Rename check: `git diff --staged --stat -M` shows a rename, not a delete plus an add.
