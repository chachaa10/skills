# Splitting

Split along the reasons. These rules decide the edges:

- Refactors and fixes first, features after. Every commit builds and passes on its own.
- Tests for the code in this change ride with it; tests for code that already exists get a `test` commit.
- A rename commits alone, with no content edit mixed in.
- A lockfile change rides with the dependency change that caused it.
- Formatting or mass whitespace and line-ending churn gets a `style` commit; warn when the churn looks accidental.
- A submodule pointer, a chmod, a symlink change, and a large or binary file each get their own commit; warn on the large or binary one.
- Generated output (`dist/`, `build/`, `node_modules/`, `.next/`, `__pycache__/`) stays out. Suggest the `.gitignore` line and a `chore(git): ignore build output` commit.

## Renames and moves

Check: `git diff --staged --stat -M` shows a rename, not a delete plus an add.

## New files

Most new files hold one reason; stage them whole. For two reasons, use the patch method on its diff and trim the added lines.

## One file, several reasons

Use the stager to split a file by hunk. Re-run `git-add-hunks.sh --list <path>` after each commit; hunk numbers are relative to the current unstaged diff. For a line-level split inside one hunk, use the patch method only when the redacted review reported no secret for that path.

**Patch method** — for line-level control. Save the diff outside the repo, choose line ranges in the patch file, trim it without printing it, and apply it to the index only:

1. `git diff <path> > /tmp/p.patch`
2. `awk 'NR>=A && NR<=B' /tmp/p.patch > /tmp/p.selected.patch`
3. `git apply --cached --recount /tmp/p.selected.patch`
4. `rm -f -- /tmp/p.patch /tmp/p.selected.patch`

Keep both patch files out of the conversation. `--recount` repairs hunk counts that go stale after trimming. For finer hunks, `git diff -U0 --inter-hunk-context=0 <path>`, then apply with `--recount --unidiff-zero`. If the path has a secret report, stage no part of it and warn instead.
