# git-commit

Turn a working tree into a short series of Conventional Commits, one reason per commit. This is an [Agent Skill](https://agentskills.io/) — instructions plus a small staging helper — for Claude Code, Pi, Codex, Cursor, GitHub Copilot, and other agents that read `SKILL.md`.

[![skills.sh](https://skills.sh/b/chachaa10/git-commit-skill)](https://skills.sh/chachaa10/git-commit-skill)

## Install

Requires Node.js 22.20+ for the `npx skills` CLI.

```bash
# project scope
npx skills add chachaa10/git-commit-skill --skill git-commit

# global scope, available in every project
npx skills add chachaa10/git-commit-skill --skill git-commit -g
```

Or clone the repo directly:

```bash
git clone https://github.com/chachaa10/git-commit-skill.git
```

## Use it

Invoke `/git-commit`, or just ask in natural language:

- `Commit these changes`
- `Split this working tree into commits`
- `Write a commit message for this`
- `Commit and push to main`

The last form is the only one that pushes. Anything short of an explicit `push to main` stops at the commit.

## What it enforces

- **Conventional Commits by default** — `type(scope): description`. A message you supply wins; the scope is guessed from the changed area.
- **One reason per commit** — unrelated changes become separate commits.
- **Exact staging** — whole paths or individual hunks, never `git add -A`, `git add .`, or `git commit -a`.
- **Secret guardrails** — reports secret-named files and high-confidence hardcoded-secret signatures in the staged scope, without printing matched values. Reviewed false positives can be allowlisted in a repo-root `.secret-ignore`; the format is documented in the stager's `--help`.
- **Report at the end** — commits, guessed scopes, warnings, and push outcome.

The full workflow lives in [`git-commit/SKILL.md`](git-commit/SKILL.md); the stager's modes live in `git-commit/git-add-hunks.sh --help`. This README intentionally does not duplicate either.

## Layout

| Path | Purpose |
| --- | --- |
| `git-commit/SKILL.md` | Skill instructions and frontmatter. |
| `git-commit/git-add-hunks.sh` | Selective stager and secret scanner. |
| `git-commit/test-git-add-hunks.sh` | Test suite for the stager. |

## Develop

Clone and run the tests:

```bash
git clone https://github.com/chachaa10/git-commit-skill.git
cd git-commit-skill
./git-commit/test-git-add-hunks.sh
```

## License

[MIT](LICENSE) © 2026 Chalex.
