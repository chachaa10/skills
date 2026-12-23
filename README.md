# git-commit

Turn a working tree into short, reviewable Conventional Commits — one reason per commit.

[![skills.sh](https://skills.sh/b/chachaa10/skills)](https://skills.sh/chachaa10/skills)
[![test](https://github.com/chachaa10/skills/actions/workflows/test.yml/badge.svg)](https://github.com/chachaa10/skills/actions/workflows/test.yml)

## Why use this instead of letting the agent decide?

A free-form agent commit is fast but unpredictable: it can sweep up unrelated files, mix several changes into one commit, invent a scope, or push before you meant to. This skill constrains those decisions and reports what it did.

| Without this skill | With this skill |
| --- | --- |
| Broad staging such as `git add -A` | Exact paths or individual hunks only |
| Mixed concerns in one commit | One reason per commit, checked with `--check-message` |
| Generated or local artifacts swept in | Default exclusions reported, never asked about |
| Unclear scope or message | `type(scope): description` by default; your subject wins, format fixes reported |
| Push timing is ambiguous | Pushes only on `commit and push` (current branch upstream) or `push to main` |
| Fiddly line splits that renumber after every commit | Stable line IDs stay valid across commits; two-attempt split cap |
| You have to inspect the transcript to know what happened | Ends with a concise report of commits, exclusions, guessed scopes, warnings, and push outcome |

The result is history you can review and revert with confidence.

## Install

Node.js 24.12+ is required to run the skill. Users need no build or install step beyond installing it.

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

## Guardrails

- Conventional Commits by default; the user’s subject wins, with missing scope or format fixes reported.
- No bulk staging: `git add -A`, `git add .`, and `git commit -a` are excluded.
- Default exclusions for generated output, Pi task artifacts, local editor files, and credential files are left out and reported without asking.
- Change content is inspected through `git-commit/bin/git-add-hunks.js --review` (or `--review --staged` for the index).
- Subjects are checked with `git-commit/bin/git-add-hunks.js --check-message '<subject>'` for one reason and 72 characters or fewer.

Full workflow details live in [`git-commit/SKILL.md`](git-commit/SKILL.md). Staging modes live in `git-commit/bin/git-add-hunks.js --help`. Reporting and trust notes live in [`SECURITY.md`](SECURITY.md).

## Development

Contributors need Node.js 24.12+ and a dev-only install. Users of the installed skill run the committed `git-commit/bin/git-add-hunks.js` with no npm step.

```bash
npm ci
npm test
npm run lint
npm run format
npm run format:check
npm run typecheck
npm run build
npm run check:dist
```

`npm run format` applies formatting; `npm run format:check` verifies it. See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution rules.

## License

[MIT](LICENSE) © 2026 Chalex.
