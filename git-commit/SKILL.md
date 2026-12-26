---
name: git-commit
description: Commit work as Conventional Commits, one reason per commit. Use for commit or split requests, amend, message-only requests, "commit and push", and explicit "push to main".
---

# Git commit

Inspect and stage changes with `bin/bach` in this skill's folder (`bin/bach help` lists commands). Leave unrelated worktree changes and existing history untouched. Report at the end; ask only at a stop condition.

## Rules

- **Exact staging.** Survey with `bin/bach review` (or `--staged`), inspect with `bin/bach diff`, and stage with `bin/bach add --paths|--hunks|--lines`. `git status`, `git diff --stat`, and `git log` are fine for paths and metadata.
  - `--dry-run` previews the exact patch without touching the index.
  - `bin/bach diff --format lines --path <file>` prints patch lines with stable 8-character IDs; `bin/bach add --lines <file> ID...` stages them. IDs survive other staging changes; hunk numbers and numeric line positions shift, so re-list them.
  - Use plain `git add` only to force a path `bach` refuses; unstage with `git restore --staged <path>`.
- **One reason per commit.** A subject needing "and" is two commits. Use bare messages; add attribution only when the user or repo history does.
- **Ref moves only through `git commit` or the requested push.** Never use `git reset --hard/--soft`, `git clean`, `git checkout` of paths or branches, `git restore` other than `--staged`, `git stash`, `git rm` without `--cached`, `git mv`, `git rebase`, `git cherry-pick`, `git merge`, `git switch`, or unprompted `git push`.
- **No bulk staging:** no `git add -A/--all/-u/./*` or `git commit -a/-am`.
- **Keep hooks, signing, and config as they are:** no `git config`, `--no-gpg-sign`, or `--no-verify`.

## Default exclusions

Leave these uncommitted and name them in the report; never ask whether to include them:

- Generated output: `dist/`, `build/`, `out/`, `.next/`, `__pycache__/`, `node_modules/`, `target/`, `*.pyc`.
- Pi task artifacts: `.pi/tasks/`, `.pi/` scratch state.
- Editor and OS files: `.DS_Store`, `Thumbs.db`, `*.swp`, `.idea/`, `.vscode/`.
- Credentials: `.env`, `.env.*` (except `.example`, `.sample`, `.template`, `.schema`), `*.pem`, `*.key`, `*.p12`, `id_rsa`, `id_ed25519`, `credentials.json`, `.npmrc`, `.netrc`.

`bin/bach` enforces these paths by default (`--allow-excluded` only when the user explicitly names an excluded path). An explicit user selection wins.

## Branch first

- **Message only:** write the message per [`MESSAGE.md`](references/MESSAGE.md) and stop; run no command that changes the tree.
- **Amend:** only when the user asks and the commit is unpushed (`git status -sb`, `git log @{u}..`). A pushed commit, or no upstream with no certainty, gets a new commit.
- **Commit:** continue at step 1. Add the push in step 4 only when the user asked for one (`push`, `commit and push`, `push to main`).

## Stop conditions

Stop, change nothing, and report when:

- `git rev-parse --is-inside-work-tree` fails.
- `git branch --show-current` prints nothing (detached HEAD).
- `git status` names a merge, rebase, cherry-pick, or revert, or `git ls-files -u` lists conflicts.
- On `main`, `master`, `trunk`, `develop`, or a user-named protected branch without permission: name the branch and ask. An explicit `push to main` in this invocation is permission for `main`.
- Nothing to commit. No empty commit.

## Intent

- User named files or said "commit what I staged": that selection is the first commit (keep the index as-is, or stage exactly those paths); it wins over exclusions and one-reason. Commit it as one commit.
- "In a single commit": one commit, every safety rule, best type.
- "Commit everything" / "just commit it": no questions; still split by reason; apply exclusions; stop conditions win.
- Too tangled to split: commit the biggest clean pieces first, then the rest with the honest type; say why.
- A single tiny change: one commit.

## Steps

Each step ends on its check; start the next only when it passes.

### 1. Survey

Run `git rev-parse --is-inside-work-tree`, `git branch --show-current`, `git status`, `git ls-files -u`, `git status --short --untracked-files=all`, `git log --oneline -n 20`, and `bin/bach review`. Test every stop condition; note branch, scope spelling, ticket style, subject voice, and binary paths. Default to Conventional Commits regardless of history. For large changes, compare `git diff --stat` with `git diff -w --stat` for whitespace or line-ending churn.

Check: no stop condition fired; the branch is named or permission is stated; you can state what changed for every non-excluded path (no untracked file unexamined unless binary).

### 2. Plan

Without a user selection, clear the index with `git reset` (unborn branch: `git rm --cached <path>` per file; files stay on disk) so each reason can be staged alone.

Plan one commit per reason in order: paths or hunks, type, scope. Use [`SPLITTING.md`](references/SPLITTING.md) for the edges; each commit must be self-contained. Reorder or merge if a commit uses something a later commit adds. After two failed line-splits of the same file, commit the largest clean piece and report the rest.

Check: with a selection the index holds exactly it; without one the index is empty and every surveyed path appears in exactly one planned commit or a stated exclusion.

### 3. Commit each reason

For each planned commit:

1. Stage with `bin/bach add` (see Rules).
2. Inspect `git diff --staged --stat` and `bin/bach review --staged`; unstage unrelated paths with `git restore --staged <path>`.
3. If the repo root has `package.json`, `Makefile`, or `pyproject.toml`, run its typecheck, lint, or test when it finishes under a minute (a rough whole-tree signal; otherwise there is no repo check).
4. Validate the subject with `bin/bach check-message '<subject>'` (on failure, split or shorten and re-check), then commit per [`MESSAGE.md`](references/MESSAGE.md). Hook failure: [`RECOVERY.md`](references/RECOVERY.md).

Check: the staged diff holds exactly the planned paths; the subject passes `check-message` and follows `MESSAGE.md`.

### 4. Verify and push when asked

Run `git status` and `git log --oneline -n 10`; re-run the repo check from step 3 if there was one (on failure: [`RECOVERY.md`](references/RECOVERY.md), stop before pushing). Confirm the commit count matches the plan and anything uncommitted has a stated reason.

Push destination from the user's words:

- **Explicit `push to main`:** permission for `main` even if protected. Read `git status -sb` and `git remote -v`; push with `git push origin HEAD:main` from any local branch.
- **`commit and push` / `push` without `main`:** read `git status -sb`; push the current branch to its upstream with `git push`, or report and stop if there is no upstream. Do not push `main` from another branch unless the user named it.
- **Neither:** leave the push to the user.

Push only that ref: no force, tags, `--all`, or remote ref deletion. Report a rejection with its exact error; do not rewrite remote history to retry.

Check: commit count matches the plan; the push succeeded or its exact rejection is in the report.

### 5. Report

End with a short reply: commits in order (short hash and subject); what stays uncommitted and why, including default exclusions; each guessed type or scope; warnings (large files, line-ending churn, failed checks, non-Conventional history); the plan in one or two lines; and the push outcome when requested (remote, destination ref, pushed hash, or exact rejection).

Check: every commit, exclusion, guess, warning, and requested push outcome is named. Claim success only with the commit list.
