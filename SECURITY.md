# Security Policy

## Supported versions

Only the latest commit on `main` is supported. This project has no release branches or backports; update by reinstalling:

```bash
npx skills add chachaa10/skills --skill git-commit -g
```

## Reporting a vulnerability

Please report privately through GitHub Security Advisories:

<https://github.com/chachaa10/skills/security/advisories/new>

Include the affected file or commit, a minimal reproduction, the impact, and a suggested fix if you have one. Never paste a real credential into a report — redact the value and describe its shape instead.

I aim to acknowledge reports within seven days and will coordinate disclosure before publishing details. If you would like credit, name it in the report.

## Scope

In scope:

- `git-commit/SKILL.md` instructions that could lead to unsafe Git actions.
- `blood/src/` implementation and the committed `git-commit/bin/bach` binary: staging behavior, path handling, index/object writes, and default exclusions.

Out of scope:

- Vulnerabilities in the Agent Skills CLI, agent runtimes, or Git itself — report those upstream.
- Credentials a user commits or pushes before this skill runs.
- Behavior that requires a user to approve a clearly reviewed change.

## Trust notes

This skill runs with the agent's permissions and ships a prebuilt native Blood binary; users need no install or build step. Review the Blood source before installing or updating. Blood's `std.crypto` is pre-alpha and unaudited; it is used here for non-security line IDs and Git object hashes that are verified by `git fsck`. Split-index and sparse-directory repositories use Git plumbing instead of the pure-Blood writer.

`bach` resolves exact paths inside the repository and refuses directories, symlinks in hunk/line modes, nested repositories, `.git` paths, paths outside the worktree, default-excluded and `.gitignore`-ignored paths (unless `--allow-excluded`), and paths with unresolved conflicts. It does not scan or redact credential values; `SKILL.md` excludes credential-named paths from normal commits by default, and the agent reviews diffs through `git-commit/bin/bach review`. If a credential is committed or pushed, rotate it first, then purge history.
