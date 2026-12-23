# git-commit

Turn a working tree into short, reviewable Conventional Commits — one reason per commit.

[![skills.sh](https://skills.sh/b/chachaa10/skills)](https://skills.sh/chachaa10/skills)
[![test](https://github.com/chachaa10/skills/actions/workflows/test.yml/badge.svg)](https://github.com/chachaa10/skills/actions/workflows/test.yml)

## Why use this instead of letting the agent decide?

A free-form agent commit is fast but unpredictable: it can sweep up unrelated files, mix several changes into one commit, invent a scope, or push before you meant to. This skill constrains those decisions and reports what it did.

| Without this skill | With this skill |
| --- | --- |
| Broad staging such as `git add -A` | Exact paths, hunks, or content-addressed patch lines only |
| Mixed concerns in one commit | One reason per commit, checked with `check-message` |
| Generated or local artifacts swept in | Default exclusions enforced and reported, never asked about |
| Unclear scope or message | `type(scope): description` by default; your subject wins, format fixes reported |
| Push timing is ambiguous | Pushes only on `commit and push` (current branch upstream) or `push to main` |
| Fiddly line splits that renumber after every commit | Stable line IDs stay valid across commits; two-attempt split cap |
| You have to inspect the transcript to know what happened | Ends with a concise report of commits, exclusions, guessed scopes, warnings, and push outcome |

The result is history you can review and revert with confidence.

## Install

No runtime installation needed: `git-commit/bin/bach` is a committed, self-contained native [Blood](https://github.com/anomalyco/blood) binary. It reads and writes Git repositories directly in Blood (v2/v3/v4 indexes, optional extensions preserved), with a Git-plumbing fallback only for split-index and sparse-directory repositories.

```bash
# current project
npx skills add chachaa10/skills --skill git-commit

# every project
npx skills add chachaa10/skills --skill git-commit -g
```

Works with agents that read `SKILL.md`, including Claude Code, Pi, Codex, Cursor, and GitHub Copilot.

## Use it

Invoke `/git-commit`, or ask naturally:

- `Commit these changes`
- `Split this work into commits`
- `Write a commit message for these changes`
- `Commit and push` — pushes the current branch to its upstream
- `Commit and push to main` — pushes `HEAD` to `origin/main`

Only the last two forms push. Anything less explicit stops at the commit.

## `bach`: the agentic-first Git staging CLI

`git-commit/bin/bach` is written entirely in Blood. It reads repositories through Blood's `pkg/git` and writes loose objects and `.git/index` (v2/v3/v4, preserving optional extensions) directly under `index.lock` — no `git` subprocesses and no temp patch files on normal repositories. Split-index and sparse-directory repositories use Git plumbing transparently.

```text
bach diff [--scope worktree|staged|head] [--format compact|json|patch|stat|lines] [--path P] [--lines]
bach add [--paths P... | --hunks FILE [all|N|N-M]... | --lines FILE [ID|N|N-M]...]
         [--dry-run] [--check] [--allow-excluded] [--format compact|json|patch] [--list FILE]
bach review [--staged] [--format compact|json]
bach check-message <subject>
bach release-notes --tag <tag> [--previous <tag>]
bach help
```

**Stable line IDs** are the first 8 hex characters of `sha256(changed patch line)`, with `#2`, `#3`, … for duplicate lines. They survive other staging changes, so an agent can list lines once and issue several commits without re-listing:

```bash
git-commit/bin/bach diff --format lines --path src/app.blood
git-commit/bin/bach add --lines src/app.blood 2779a458 1113f38e --dry-run
git-commit/bin/bach add --lines src/app.blood 2779a458 1113f38e
```

`--dry-run` and `--check` compute the exact patch and resulting blob OID without touching the index. `--format json` returns structured files, hunks, line IDs, plans, and warnings for machine consumption.

## Guardrails

- Conventional Commits by default; the user's subject wins, with missing scope or format fixes reported.
- No bulk staging: `git add -A`, `git add .`, and `git commit -a` are excluded.
- Default exclusions for generated output, Pi task artifacts, local editor files, and credential files are enforced and reported without asking.
- Refuses directories, symlinks in hunk/line mode, nested repositories, `.git` paths, outside-repo paths, conflicts, default-excluded paths, and `.gitignore`-ignored paths (override explicitly with `--allow-excluded`).
- Mode changes stay unstaged with a warning; binary, symlink, and deletion changes stage whole with `--paths`.
- Change content is inspected through `git-commit/bin/bach review` or `bach diff`.

Full workflow details live in [`git-commit/SKILL.md`](git-commit/SKILL.md). Architecture and design notes live in [`docs/BLOOD-ARCHITECTURE.md`](docs/BLOOD-ARCHITECTURE.md), benchmarks in [`docs/BENCHMARK.md`](docs/BENCHMARK.md), and reporting and trust notes in [`SECURITY.md`](SECURITY.md).

## Development

Contributors need [Blood 0.0.20](https://github.com/anomalyco/blood) (pinned — Blood is pre-alpha with no back-compat before 1.0) and Clang 16+. The committed `git-commit/bin/bach` binary requires no build or install step for users.

```bash
export PATH="$HOME/.blood/bin:$PATH"
blood pkg lock
blood test
blood check
blood lint
blood build bach.main -o git-commit/bin/bach
blood run scripts/check_bin.blood -- --update
blood run scripts/check_bin.blood
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution rules.

## License

[MIT](LICENSE) © 2026 Chalex.
