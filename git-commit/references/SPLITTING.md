# Splitting

Split along the reasons. These rules decide the edges:

- Refactors and fixes first, features after. Every commit builds and passes on its own.
- Tests for the code in this change ride with it; tests for code that already exists get a `test` commit.
- A rename commits alone, with no content edit mixed in.
- A lockfile change rides with the dependency change that caused it.
- Formatting or mass whitespace and line-ending churn gets a `style` commit; warn when the churn looks accidental.
- A submodule pointer, a chmod, a symlink change, and a large or binary file each get their own commit; warn on the large or binary one.
- Generated output in the user’s repository (`dist/`, `build/`, `node_modules/`, `.next/`, `__pycache__/`) stays out. Suggest the `.gitignore` line and a `chore(git): ignore build output` commit. This skill’s committed `git-commit/dist/` is an intentional exception: it lets users run the tool with no build step, and CI checks its freshness.

## Renames and moves

Check: `git diff --staged --stat -M` shows a rename, not a delete plus an add.

## New files

Most new files hold one reason; stage them whole. For two reasons, use the patch method on its diff and trim the added lines.

## One file, several reasons

Use the stager to split a file by hunk. Re-run `bin/git-add-hunks.js --list <path>` after each commit; hunk numbers are relative to the current unstaged diff.

For a line-level split inside one hunk, use the stager's line mode:

1. `bin/git-add-hunks.js --list --lines <path>` — patch lines with their current position and a stable 8-character ID (zero context).
2. `bin/git-add-hunks.js --lines <path> <ID>...` — stage those changed lines; the stager resolves IDs against the current diff, restores the hunk header, applies to the index with `--recount --unidiff-zero`, and removes its temp patch files. Selecting only the `+` line stages an insertion; only the `-` line stages a deletion.
3. Numeric `N[-M]` selectors still stage patch positions and shift after every staging change; re-run `--list --lines` when using numbers. Identical duplicate lines get `#2`, `#3` suffixes in patch order, so stage all duplicates of one line together when possible.

After two failed attempts to split the same file, stop splitting: commit the biggest clean piece and report the rest with the reason.

**Manual patch method** — fallback only for a split the stager cannot express. Save the diff outside the repo, choose line ranges in the patch file, trim it, and apply it to the index only:

1. `git diff -U0 --inter-hunk-context=0 <path> > /tmp/p.patch`
2. `awk 'NR>=A && NR<=B' /tmp/p.patch > /tmp/p.selected.patch` (include the `@@` hunk header)
3. `git apply --cached --recount --unidiff-zero /tmp/p.selected.patch`
4. `rm -f -- /tmp/p.patch /tmp/p.selected.patch`

Keep both patch files out of the conversation. `--recount` repairs hunk counts that go stale after trimming.
