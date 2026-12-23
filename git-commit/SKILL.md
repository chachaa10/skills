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
- **Commit.** Continue at Preflight. An explicit `push to main` or `commit and push` in this invocation adds step 8.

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
- **Ref moves through `git commit`**, except Amend and step 8. Keep out `git reset --hard`/`--soft`, `git clean`, `git checkout .`/`-- <file>`/`<branch>`, `git restore` other than `--staged`, `git stash`, `git rm` without `--cached`, `git mv`, `git rebase`, `git cherry-pick`, `git merge`, `git switch`, `git push`.
- **Keep hooks, signing, and config as they are.** No `git config`, `--no-gpg-sign`, or `--no-verify`.
- **No bulk staging.** Keep out `git add -A`/`--all`/`-u`/`.`/`*` and `git commit -a`/`-am`.

## Steps

Each step ends on its check. Start the next only when the check passes.

### 1. Preflight

Run `git rev-parse --is-inside-work-tree`, `git branch --show-current`, `git status`, and `git ls-files -u`.

Check: every stop condition was tested and none fired; the branch is named or permission is stated.

### 2. Read recent commits

Run `git log --oneline -n 20` for scope spelling, subject voice, language, and issue references. Default to Conventional Commits regardless of history.

Check: you can state the scopes and ticket style seen in those subjects, and your planned subjects use the message format in [`MESSAGE.md`](references/MESSAGE.md). When history does not use Conventional Commits, say so in the report.

### 3. Survey the changes

Run `git status --short --untracked-files=all` and `bin/bach review`. The status command gives the exact path list; the review gives status, index/worktree patches, and untracked files. Record binary paths; their contents stay out. Apply the default exclusions to the path list.

For a large change, compare `git diff --stat` with `git diff -w --stat`: a file that changes only without `-w` is whitespace or line-ending churn.

Check: for every non-excluded path in the status command's output, you can state what changed from the review; no untracked file is unexamined unless binary.

### 4. Honor the user's selection

The user can narrow the first commit by naming files or saying "commit what I staged".

- Staged: the index is the first commit; add nothing.
- Named: stage exactly those files with `bin/bach add --paths ...` and unstage the rest.
- Neither: if the index is empty there is nothing to unstage; otherwise unstage everything with `git reset`, so each reason can be staged alone.

The user's selection wins over the one-reason rule and the default exclusions; commit it as one commit. On an unborn branch, if `git reset` complains, unstage file by file with `git rm --cached <path>`; files stay on disk.

Check: with a selection, the index holds exactly the selected changed files and is not empty; without one, the index is empty and each reason can be staged alone.

### 5. Plan the commits

List every commit in order: paths or hunks, type, scope. Use [`SPLITTING.md`](references/SPLITTING.md) for the edges. Plan the smallest sensible pieces; no approval question.

Revise the plan for these faults:

- A commit uses something a later commit adds. Reorder, or merge the truly tangled pair.
- Over-splitting. Keep a function with its only caller and a rename with the imports it forces. Each commit stands and builds on its own.

Limit split attempts: after two failed attempts to split the same file by line, stop splitting, commit the biggest clean piece, and report the rest as left uncommitted with the reason.

Check: every path from step 3 appears in exactly one planned commit or a stated exclusion.

### 6. Commit one reason at a time

For each planned commit:

1. Stage that piece with `bin/bach add` (explicit `--paths`, `--hunks`, or `--lines`). Stable line IDs remain valid between commits, while hunk and numeric patch-line numbers shift.
2. Read `git diff --staged --stat` and `bin/bach review --staged`. Unstage unrelated paths with `git restore --staged <path>`.
3. Look only at root `package.json`, `Makefile`, and `pyproject.toml`. Run a defined typecheck, lint, or test when it takes under a minute; it reads the whole tree, so it is a rough signal, not proof this commit stands alone. Without one of those files, there is no repo check.
4. Check the subject with `bin/bach check-message '<subject>'`. On failure, split the commit or shorten the subject and re-check.
5. Commit with a safe message from [`MESSAGE.md`](references/MESSAGE.md).
6. A hook failure has its own path: [`RECOVERY.md`](references/RECOVERY.md).

Check: the staged diff holds exactly its planned paths, and the message passes `check-message` and follows `MESSAGE.md`.

### 7. Verify

Run `git status` and `git log --oneline -n 10`.

Check: the commit count matches the plan, and nothing is left uncommitted unless named with a reason.

Run the repo check once more when step 6 found one. On failure, follow [`RECOVERY.md`](references/RECOVERY.md) and stop before pushing.

### 8. Push, only when asked

Pick the destination from the user's words:

- **Explicit `push to main`.** Permission to push `main` even if it is protected. Read `git status -sb` and `git remote -v`; use `origin` and push with `git push origin HEAD:main`. A commit on any local branch is pushed to `main`.
- **`commit and push` / `push` without naming `main`.** Push the current branch to its configured upstream with `git push`. Read `git status -sb` first; if there is no upstream, report that and stop without pushing. Do not push to `main` from a different branch unless the user named `main`.
- **Neither.** Leave the push to the user and go to Report.

Push only that ref: no force, tags, `--all`, or remote ref deletion. Report a rejection with its exact error; do not retry by rewriting remote history.

Check: the push returned success, or its exact rejection is in the report.

### 9. Report

End with a short reply:

1. The commits in order: short hash and subject.
2. What stays uncommitted, and why, including default exclusions.
3. Each guessed type or scope.
4. Warnings: large files, line-ending churn, failed checks, a repo without Conventional Commits.
5. The plan you followed, in one or two lines.
6. Push outcome when a push was requested: remote, destination ref, pushed hash, or exact rejection.

Check: every commit and stated exclusion is named, every guess and warning is named, and the push outcome is named when requested. Claim success only with the commit list.
