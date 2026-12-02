# git-commit

Turn a working tree into short, reviewable Conventional Commits — one reason per commit.

[![skills.sh](https://skills.sh/b/chachaa10/git-commit-skill)](https://skills.sh/chachaa10/git-commit-skill)
[![test](https://github.com/chachaa10/git-commit-skill/actions/workflows/test.yml/badge.svg)](https://github.com/chachaa10/git-commit-skill/actions/workflows/test.yml)

## Why use this instead of letting the agent decide?

A free-form agent commit is fast but unpredictable: it can sweep up unrelated files, mix several changes into one commit, invent a scope, skip secret checks, or push before you meant to. This skill constrains those decisions and reports what it did.

| Without this skill | With this skill |
| --- | --- |
| Broad staging such as `git add -A` | Exact paths or individual hunks only |
| Mixed concerns in one commit | One reason per commit |
| Secret review left to chance | Secret-named files and high-confidence credential signatures are checked in the staged scope |
| Unclear scope or message | `type(scope): description` by default; your message always wins |
| Push timing is ambiguous | Pushes only when you explicitly say `push to main` |
| You have to inspect the transcript to know what happened | Ends with a concise report of commits, guessed scopes, warnings, and push outcome |

The result is history you can review and revert with confidence, with fewer accidental secret leaks.

## Install

Node.js 22.20+ is needed for the `npx skills` CLI.

```bash
# current project
npx skills add chachaa10/git-commit-skill --skill git-commit

# every project
npx skills add chachaa10/git-commit-skill --skill git-commit -g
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

- Conventional Commits by default; a user-supplied message wins.
- No bulk staging: `git add -A`, `git add .`, and `git commit -a` are excluded.
- Secret findings are reported with `path:line (label)` and never print the matched value.
- A repo-root `.secret-ignore` can allowlist reviewed false positives; the stager's `--help` documents the format.

Full workflow details live in [`git-commit/SKILL.md`](git-commit/SKILL.md). Staging modes live in `git-commit/git-add-hunks.sh --help`.

## Development

```bash
./git-commit/test-git-add-hunks.sh
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution rules.

## License

[MIT](LICENSE) © 2026 Chalex.
