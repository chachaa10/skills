# Commit message

Format: `type(scope): description`; follow repo spelling and conventions where they exist.

## Scope

Every commit needs one lowercase-word scope. Choose, in order:

1. A scope the user named.
2. The repo's scope for this area, spelled as in `git log --oneline -n 20`.
3. The changed files' area: package, top folder, module, or feature (`api`, `auth`, `cli`, `ui`, `db`).
4. Fallbacks: `readme` (or doc area) for docs, `deps` for dependency bumps, `github` for CI, `git` for `.gitignore`, `config` for tooling, `core` for cross-cutting, `repo` for repo-wide.

One scope per commit; unrelated areas are two commits. Report any guessed scope.

## Subject

72 characters or fewer (or the repo's stricter limit), imperative, lowercase start, no period; keep proper nouns, acronyms, and issue numbers. Add a body after a blank line only when the "why" is not obvious; explain the why, wrapped near 72 characters.

Breaking change: `!` after type or scope (`feat(api)!:`) plus footer `BREAKING CHANGE: <what breaks and what to do>`.

When the user supplies a message, use it; fix a missing scope or format and say so.

## Type by meaning

`feat` new user-visible behavior (with tests) · `fix` repaired broken behavior · `refactor` shape changed, behavior kept · `perf` speed or memory · `test` tests for existing code · `build` deps, lockfiles, build config · `ci` CI files · `chore` housekeeping, `.gitignore`, editor or tooling config · `docs` docs or comments only · `style` whitespace or formatting only · `revert` undo an earlier commit.

`revert`: subject `revert(<original scope>): <original description>`, body `This reverts commit <full sha>.`

## Issue references

- The fixing commit carries the number at the end of the title and the footer `Closes #123` (or the repo's equivalent), separated by a blank line; the body may be empty.
- Number sources: the user, a branch name that clearly holds it (`fix/123-missing-user`), or the repo's ticket style (`(PROJ-123)`).
- Non-fixing commits use footer `Refs #123`. One issue per title; a second goes in the footer.
- No number findable: omit it, never guess, and say so in the report.

## Write it safely

Write the message with a quoted heredoc:

```sh
git commit -F - <<'EOF'
fix(api): return 404 when user is missing (#123)

Closes #123
EOF
```

A one-line message may use `git commit -m 'type(scope): subject'`. Keep credential values out of the message.
