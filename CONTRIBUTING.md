# Contributing

Focused fixes, regression tests, and documentation improvements are welcome.

## Ground rules

- Keep workflow guidance in `git-commit/SKILL.md` and the implementation in `blood/src/`. The Blood source under `blood/src/` is the source of truth for behavior; `git-commit/bin/bach` is its committed build output.
- Add a regression test in `blood/test/` for every behavior change.
- Use fake, mixed-character fixtures. Never commit real credentials.
- No TypeScript, JavaScript, or npm dependencies in this repository.

## Development setup

Install Blood 0.0.23 (pinned) and add it to your PATH (Clang 16+ is required to compile Blood programs):

```bash
curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh && sh install.sh
export PATH="$HOME/.blood/bin:$PATH"
blood pkg lock
```

Development commands:

| Command | Purpose |
| --- | --- |
| `blood test` | Run the Blood unit and Git round-trip tests |
| `blood check` | Incremental type, ownership and lint checks |
| `blood lint` | Enforce Blood lint rules (see `blood-lint.json`) |
| `blood build bach.main -o git-commit/bin/bach` | Rebuild the committed binary |
| `blood run scripts/check_bin.blood -- --update` | Refresh `git-commit/bin/bach.fingerprint` after rebuilding the binary |
| `BLOOD_NO_VERDICT_CACHE=1 blood test` | Run every test without cached verdicts |
| `blood run scripts/check_bin.blood` | Verify sources match the fingerprint and the binary compiles and runs |

Blood is pre-alpha and compiled binaries embed store-dependent metadata, so CI verifies the source fingerprint plus a fresh build/smoke test rather than byte equality.

## Proposing a change

For behavior changes, open an issue first with the current output, the expected output, and a minimal fixture. Keep each pull request focused on one reason and describe the user-visible result.

## Commits and pull requests

- Use Conventional Commits, for example `fix(bach): tighten ignored-path checks`.
- Stage exact paths, hunks, or stable-ID lines with `git-commit/bin/bach`. Do not use `git add -A`, `git add .`, or `git commit -a`.
- Run the full test suite and the other dev checks before opening a pull request, and report the results.
- Release notes are generated from Conventional Commits by `bach release-notes` when a `v*` tag is pushed. Keep commit types accurate.

Security issues follow the private reporting process in [SECURITY.md](SECURITY.md), not a public issue.

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
