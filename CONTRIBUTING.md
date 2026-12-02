# Contributing

Focused fixes, regression tests, documentation improvements, and new high-confidence secret signatures are welcome.

## Ground rules

- Keep workflow guidance in `git-commit/SKILL.md` and implementation details in `git-commit/git-add-hunks.sh`. The script is the source of truth for its own behavior.
- Add a regression test in `git-commit/test-git-add-hunks.sh` for every behavior change.
- New secret signatures must be provider-specific. Placeholder values such as `ghp_xxxx`, `your-token-here`, and documentation-style DSNs must remain clean.
- Use fake, mixed-character fixtures. Never commit real credentials.

## Development setup

```bash
git clone https://github.com/chachaa10/git-commit-skill.git
cd git-commit-skill
./git-commit/test-git-add-hunks.sh
```

## Proposing a change

For behavior changes or new signatures, open an issue first with the current output, the expected output, and a minimal fixture. Keep each pull request focused on one reason and describe the user-visible result, including any false-positive tradeoff.

## Commits and pull requests

- Use Conventional Commits, for example `fix(git-commit): tighten DSN placeholder filter`.
- Stage exact paths or hunks. Do not use `git add -A`, `git add .`, or `git commit -a`.
- Run the full test suite before opening a pull request and report the result.
- Release notes are generated from Conventional Commits when a `v*` tag is pushed. Keep commit types accurate.

Security issues follow the private reporting process in [SECURITY.md](SECURITY.md), not a public issue.

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
