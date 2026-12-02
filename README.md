# git-commit

Turn a working tree into short, reviewable Conventional Commits — one reason per commit.

[![skills.sh](https://skills.sh/b/chachaa10/skills)](https://skills.sh/chachaa10/skills)
[![test](https://github.com/chachaa10/skills/actions/workflows/test.yml/badge.svg)](https://github.com/chachaa10/skills/actions/workflows/test.yml)

## Why use this instead of letting the agent decide?

A free-form agent commit is fast but unpredictable: it can sweep up unrelated files, mix several changes into one commit, invent a scope, skip secret checks, or push before you meant to. This skill constrains those decisions and reports what it did.

| Without this skill | With this skill |
| --- | --- |
| Broad staging such as `git add -A` | Exact paths or individual hunks only |
| Mixed concerns in one commit | One reason per commit |
| Secret review left to chance | Secret-named files and high-confidence credential signatures are checked; diff output is redacted, including opaque tokens, so values stay out of the model's context |
| Unclear scope or message | `type(scope): description` by default; your subject wins, format fixes reported |
| Push timing is ambiguous | Pushes only when you explicitly say `push to main` |
| You have to inspect the transcript to know what happened | Ends with a concise report of commits, guessed scopes, warnings, and push outcome |

The result is history you can review and revert with confidence, with fewer accidental secret leaks.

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
- `Commit and push to main`

Only the last form pushes. Anything less explicit stops at the commit.

## Guardrails

- Conventional Commits by default; the user’s subject wins, with missing scope or format fixes reported.
- No bulk staging: `git add -A`, `git add .`, and `git commit -a` are excluded.
- Change content is inspected through `git-commit/bin/git-add-hunks.js --review`; matching diff lines and opaque values become `[REDACTED]` and secret-bearing files are withheld entirely.
- Secret findings are reported with `path:line (label)` and never print the matched value.
- A repo-root `.secret-ignore` can allowlist reviewed content findings; it cannot suppress name-based findings or line redaction. The stager's `--help` documents the format.

Full workflow details live in [`git-commit/SKILL.md`](git-commit/SKILL.md). Staging modes live in `git-commit/bin/git-add-hunks.js --help`. Reporting and trust notes live in [`SECURITY.md`](SECURITY.md).

## False positives

Put `.secret-ignore` at the repository root — the same directory as `.git`, not inside the skill folder. Write one extended regular expression per line. Blank lines and lines starting with `#` are ignored. Each pattern is matched against the finding text `path:line (label)`, so anchor it to avoid hiding unrelated findings.

```text
# Reviewed documentation DSN
^docs/dsn\.md:[0-9]+ \(database credential URL\)$
^tests/fixtures/aws\.txt:1 \(AWS access key\)$
```

After editing, rerun `git-commit/bin/git-add-hunks.js --review`: allowlisted content findings are counted as ignored and are no longer withheld. The file cannot suppress name-based findings such as `.env` or `key.pem`, and it does not disable line-level `[REDACTED]` output.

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
