# Commit message

Format: `type(scope): description`.

Every commit needs a scope: one lowercase word for the code area. Pick it in this order:

1. A scope the user named.
2. A scope the repo uses for this area, spelled exactly as in `git log --oneline -n 20`.
3. The area of the changed files: monorepo package, top folder, module, or feature (`api`, `auth`, `cart`, `cli`, `ui`, `db`).

Fallback scopes: `readme` (or the doc area) for docs, `deps` for dependency bumps, `github` for CI, `git` for `.gitignore`, `config` for tooling and editor settings. A cross-cutting change takes the broadest shared name, or `core`; a repo-wide change takes `repo`. A broad `repo` scope in unrelated commits does not override the area of the change.

Follow the scope pattern in history; take the closest match and report a guessed scope. One scope per commit; two unrelated areas are two commits.

Subject: 72 characters or fewer (or the repo's stricter limit); imperative ("add", not "added"); lowercase start; no period. Keep proper nouns and acronyms (`add OAuth support`). Shorten the description; keep the scope and issue number.

Body after a blank line, only when the "why" is not obvious. Explain the why; wrap near 72 characters.

Breaking change: `!` after the type or scope (`feat(api)!:`) plus the footer `BREAKING CHANGE: <what breaks and what to do>`.

When the user supplies a message, use it. Add a missing scope or fix the format, and say so. A guessed type or scope takes the closest fit, keeps its scope, and goes in the report.

## Type by meaning

| Type | Use for |
| --- | --- |
| `feat` | new behavior a user can see, with its tests |
| `fix` | broken behavior, now repaired |
| `refactor` | shape changed, behavior kept |
| `perf` | speed or memory improved |
| `test` | tests for code that already exists |
| `build` | dependency bumps and lockfiles, bundler or compiler config |
| `ci` | CI files (`.github/workflows`, pipelines) |
| `chore` | housekeeping, `.gitignore`, editor config, tooling |
| `docs` | comments and documentation only |
| `style` | whitespace, formatting, semicolons, nothing else |
| `revert` | undoes an earlier commit |

`revert`: subject `revert(<scope of the original>): <original description>`, body `This reverts commit <full sha>.`

## Issue references

- The fixing commit carries the number at the end of the title and the footer `Closes #123` (or the repo's equivalent). Separate the footer with a blank line; the body may be empty.
- Number sources: the user, a branch name that clearly holds it (`fix/123-missing-user`), or the repo's ticket style (`(PROJ-123)`).
- Only the fixing commit carries the number in the title; related and preparatory commits take `Refs #123` in the footer.
- One issue per title; a second goes in the footer.
- When no number is findable, leave it out, never guess, and say so in the report.

## Write the message safely

Default to a quoted heredoc; it survives backticks, `$`, `!`, and quotes:

```sh
git commit -F - <<'EOF'
fix(api): return 404 when user is missing (#123)

The handler returned 200 with an empty body, so clients could not tell
a missing user from an empty profile.

Closes #123
EOF
```

The quoted `'EOF'` stops the shell reading `$` in the text. A plain one-line message may use `git commit -m 'type(scope): subject'` with single quotes. Keep credential values out of the message.
