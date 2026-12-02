# Contributing

Thanks for helping improve `git-commit`.

## Before you start

Open an issue for behavior changes or new secret signatures. Include a minimal file or diff that shows the current result and the result you expect.

## Setup

```bash
git clone https://github.com/chachaa10/git-commit-skill.git
cd git-commit-skill
./git-commit/test-git-add-hunks.sh
```

## Making changes

- Keep the workflow in `git-commit/SKILL.md` and the mechanics in `git-commit/git-add-hunks.sh`. Do not restate script behavior in `SKILL.md`; the script is the source of truth.
- Add a regression test in `git-commit/test-git-add-hunks.sh` for every behavior change.
- New secret signatures must be provider-specific. Placeholder values such as `ghp_xxxx`, `your-token-here`, and docs-style DSNs must stay clean.
- Never commit real credentials. Use obviously fake, mixed-character fixtures.
- Do not add generated `.pi/tasks` artifacts or local editor files.

## Commits and pull requests

- Use Conventional Commits: `type(scope): description`, for example `fix(git-commit): tighten DSN placeholder filter`.
- Stage exact paths or hunks. Do not use `git add -A`, `git add .`, or `git commit -a`.
- Run the full test suite before opening a pull request and report the result.
- Keep pull requests focused on one reason; describe user-visible behavior and any false-positive tradeoff.

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
