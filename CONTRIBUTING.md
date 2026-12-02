# Contributing

Focused fixes, regression tests, documentation improvements, and new high-confidence secret signatures are welcome.

## Ground rules

- Keep workflow guidance in `git-commit/SKILL.md` and implementation details in `git-commit/bin/git-add-hunks.js`, `git-commit/src/`, and the committed `git-commit/dist/`. The TypeScript source in `git-commit/src/` is the source of truth for behavior.
- Add a regression test in `git-commit/test/` for every behavior change.
- New secret signatures must be provider-specific. Placeholder values such as `ghp_xxxx`, `your-token-here`, and documentation-style DSNs must remain clean.
- Use fake, mixed-character fixtures. Never commit real credentials.

## Development setup

Node.js 24.12+ is required. Contributors install dev-only dependencies with `npm ci`; users of the installed skill run `git-commit/bin/git-add-hunks.js` with no install or build step.

```bash
git clone https://github.com/chachaa10/skills.git
cd skills
npm ci
```

Dev scripts:

| Command | Purpose |
| --- | --- |
| `npm test` | Run the Vitest suite |
| `npm run lint` | Run oxlint, including the zero-comments rule |
| `npm run format` | Apply oxfmt formatting |
| `npm run format:check` | Check formatting without writing |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm run build` | Rebuild `git-commit/dist/` from `git-commit/src/` |
| `npm run check:dist` | Verify committed build output is fresh |

## Proposing a change

For behavior changes or new signatures, open an issue first with the current output, the expected output, and a minimal fixture. Keep each pull request focused on one reason and describe the user-visible result, including any false-positive tradeoff.

## Commits and pull requests

- Use Conventional Commits, for example `fix(git-commit): tighten DSN placeholder filter`.
- Stage exact paths or hunks. Do not use `git add -A`, `git add .`, or `git commit -a`.
- Run the full test suite and the other dev checks before opening a pull request, and report the results.
- Release notes are generated from Conventional Commits by `scripts/generate-release-notes.ts` when a `v*` tag is pushed. Keep commit types accurate.

Security issues follow the private reporting process in [SECURITY.md](SECURITY.md), not a public issue.

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
