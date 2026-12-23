---
name: git-commit
description: Commit work as Conventional Commits, one reason per commit. Use for commit or split requests, amend, message-only requests, "commit and push", and explicit "push to main".
---

# Git commit

Stage exact paths, hunks or stable-ID patch lines with `bin/bach` (a native Blood binary in this skill's folder), then append commits; leave the worktree and existing history untouched. Report at the end; ask only at a stop condition.

The binary is self-contained; users need no build step or extra runtime. It reads Git repositories directly through Blood's `pkg/git` and writes loose objects and `.git/index` (v2/v3/v4, preserving optional extensions) under `index.lock` — no `git` subprocesses for staging or diffing on normal repositories. Split-index and sparse-directory repositories use Git plumbing transparently while keeping the same commands and selectors.

## Branches

Pick the branch before touching the tree:

- **Message only.** When the user asked for a message and nothing else, write it with [`MESSAGE.md`](references/MESSAGE.md) and stop. Run no command that changes the tree.
- **Amend.** Only when the user asks and the commit is unpushed. Check `git status -sb` and `git log @{u}..`; a pushed commit, or no upstream with no certainty, gets a new commit instead. This is the one case where `git commit --amend` replaces the ref-move rule below.
- **Commit.** Continue at Survey. An explicit `push to main` or `commit and push` in this invocation adds the push in step 4.

## Intent

- "Commit everything" / "just commit it": no questions; still split by reason; apply default exclusions; stop conditions win.
- "In a single commit": one commit, every safety rule, the best type.
- Too tangled to separate: commit the biggest clean pieces first, then the rest with the honest type; say why.
- One tiny change: one commit.

## Default exclusions

Leave these out of every commit and name them in the report; never ask whether to include them:

- Generated output: `dist/`, `build/`, `out/`, `.next/`, `__pycache__/`, `node_modules/`, `target/`, `*.pyc`.
- Pi task artifacts: `.pi/tasks/`, `.pi/` scratch state.
- Local editor and OS files: `.DS_Store`, `Thumbs.db`, `*.swp`, `.idea/`, `.vscode/`.
- Credential files: `.env`, `.env.*` (except `.example`, `.sample`, `.template`, `.schema`), `*.pem`, `*.key`, `*.p12`, `id_rsa`, `id_ed25519`, `credentials.json`, `.npmrc`, `.netrc`.

`bin/bach` enforces these path exclusions by default (pass `--allow-excluded` only when the user explicitly names an excluded path). They are path exclusions for normal commits, not a scan. If the user names a path explicitly, the user's selection wins.

## Stop conditions

Stop, change nothing, and report when:

- `git rev-parse --is-inside-work-tree` fails.
- `git branch --show-current` prints nothing (detached HEAD).
- `git status` names a merge, rebase, cherry-pick, or revert, or `git ls-files -u` lists conflicts.
- On `main`, `master`, `trunk`, `develop`, or a user-named protected branch without permission: name the branch and ask. An explicit `push to main` in this invocation is permission for `main`.
- `git status` shows nothing to commit. No empty commit.

## Ground rules

- **Exact paths, hunks or lines.** Inspect and stage with `bin/bach` in this skill's folder; run `bin/bach help` for the full command list.
  - Survey: `bin/bach review` (status + unified diffs of worktree changes), `bin/bach review --staged` (index only). Both accept `--format json`.
  - Whole paths: `bin/bach add --paths <path>...` (content, mode, deletion, rename, binary, symlink).
  - Hunks: `bin/bach add --list <file>` to list hunks, then `bin/bach add --hunks <file> 1 3` (or `all`, `N-M`).
  - Stable-ID lines: `bin/bach diff --format lines --path <file>` prints numbered patch lines with 8-character IDs (SHA-256 of the changed line, `#N` for duplicates). Stage with `bin/bach add --lines <file> ID...`. IDs stay valid across commits and other staging changes, so no re-listing is needed between commits; numeric `N[-M]` positions refer to the current zero-context patch and shift after staging.
  - `bin/bach add --dry-run` (or `--check`) computes the exact patch and resulting blob OID without touching the index. Prefer a dry-run before an unexpected partial staging.
  - Use plain `git add` only when `bin/bach` refuses a path (for example a default-excluded or `.gitignore`-ignored path you deliberately want to force). Unstage with `git restore --staged <path>`.
- **Plain inspection.** Read change content through `bin/bach review` / `bin/bach diff`. `git status`, `--stat`, and `git log` remain available for paths and metadata.
- **One reason per commit.** A subject needing "and" is two commits. Use bare messages; add attribution lines only when the user or repo history does.
- **Ref moves through `git commit`**, except Amend and the push in step 4. Keep out `git reset --hard`/`--soft`, `git clean`, `git checkout .`/`-- <file>`/`<branch>`, `git restore` other than `--staged`, `git stash`, `git rm` without `--cached`, `git mv`, `git rebase`, `git cherry-pick`, `git merge`, `git switch`, `git push`.
- **Keep hooks, signing, and config as they are.** No `git config`, `--no-gpg-sign`, or `--no-verify`.
- **No bulk staging.** Keep out `git add -A`/`--all`/`-u`/`.`/`*` and `git commit -a`/`-am`.

## Steps

Each step ends on its check. Start the next only when the check passes.

### 1. Survey

Run `git rev-parse --is-inside-work-tree`, `git branch --show-current`, `git status`, `git ls-files -u`, `git log --oneline -n 20`, `git status --short --untracked-files=all`, and `bin/bach review`. Test every stop condition first; note the branch, scope spelling, ticket style, binary paths, and subject voice. Default to Conventional Commits regardless of history. Apply the default exclusions. For a large change, compare `git diff --stat` with `git diff -w --stat` to spot whitespace or line-ending churn.

Check: no stop condition fired, the branch is named or permission is stated, and you can state what changed for every non-excluded path (no untracked file unexamined unless binary).

### 2. Select and plan

If the user named files or said "commit what I staged", that selection is the first commit: keep the staged index as-is, or stage exactly those files with `bin/bach add --paths ...`. Their selection wins over one-reason and exclusions; commit it as one commit. Otherwise clear the index with `git reset` (on an unborn branch, `git rm --cached <path>` file by file; files stay on disk) so each reason can be staged alone.

For the remaining changes, plan one commit per reason in order: paths or hunks, type, scope. Use [`SPLITTING.md`](references/SPLITTING.md) for the edges: refactors and fixes before features, tests with their code, each commit self-contained, no over-splitting. Reorder or merge if a commit uses something a later commit adds. After two failed attempts to split the same file by line, commit the biggest clean piece and report the rest.

Check: with a selection the index holds exactly it; without one the index is empty and every surveyed path appears in exactly one planned commit or a stated exclusion.

### 3. Commit one reason at a time

For each planned commit:

1. Stage with `bin/bach add` (`--paths`, `--hunks`, or `--lines`; `--dry-run` previews). Stable line IDs survive other staging changes; hunk and numeric patch-line numbers shift.
2. Inspect `git diff --staged --stat` and `bin/bach review --staged`; unstage unrelated paths with `git restore --staged <path>`.
3. Look only at root `package.json`, `Makefile`, and `pyproject.toml`. Run a defined typecheck, lint, or test under a minute as a rough whole-tree signal; without one of those files there is no repo check.
4. Validate with `bin/bach check-message '<subject>'` (on failure, split or shorten and re-check), then commit using [`MESSAGE.md`](references/MESSAGE.md). Hook failure: [`RECOVERY.md`](references/RECOVERY.md).

Check: the staged diff holds exactly its planned paths, and the subject passes `check-message` and follows `MESSAGE.md`.

### 4. Verify and push when asked

Run `git status` and `git log --oneline -n 10`; re-run the repo check from step 3 if there was one (on failure: [`RECOVERY.md`](references/RECOVERY.md), stop before pushing). Check the commit count matches the plan and anything uncommitted has a stated reason.

Then pick the destination from the user's words:

- **Explicit `push to main`.** Permission to push `main` even if protected. Read `git status -sb` and `git remote -v`; push with `git push origin HEAD:main` from any local branch.
- **`commit and push` / `push` without naming `main`.** Read `git status -sb`; push the current branch to its upstream with `git push`, or report and stop if there is no upstream. Do not push `main` from another branch unless the user named `main`.
- **Neither.** Leave the push to the user and go to Report.

Push only that ref: no force, tags, `--all`, or remote ref deletion. Report a rejection with its exact error; do not retry by rewriting remote history.

Check: commit count matches the plan, and the push succeeded or its exact rejection is in the report.

### 5. Report

End with a short reply: commits in order (short hash and subject); what stays uncommitted and why, including default exclusions; each guessed type or scope; warnings (large files, line-ending churn, failed checks, non-Conventional history); the plan in one or two lines; and the push outcome when requested (remote, destination ref, pushed hash, or exact rejection).

Check: every commit, exclusion, guess, warning, and requested push outcome is named. Claim success only with the commit list.
