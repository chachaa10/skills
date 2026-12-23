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

I aim to acknowledge reports within seven days and will coordinate disclosure before publishing details. If you would like credit, say so in the report.

## Scope

In scope:

- `git-commit/SKILL.md` instructions that could lead to unsafe Git actions.
- `git-commit/bin/git-add-hunks.js`, `git-commit/src/`, and committed `git-commit/dist/` staging behavior and path handling.

Out of scope:

- Vulnerabilities in the Agent Skills CLI, agent runtimes, or Git itself — report those upstream.
- Credentials a user commits or pushes before this skill runs.
- Behavior that requires a user to approve a clearly reviewed change.

## Trust notes

This skill runs with the agent's permissions and needs Node.js 24.12+; users need no install or build step. Review the source before installing or updating.

The stager resolves exact paths inside the repository and refuses symlinks, directories, nested repositories, and paths with unresolved conflicts in hunk and line modes. It does not scan or redact credential values; `SKILL.md` excludes credential-named paths from normal commits by default, and the agent reviews diffs through `git-commit/bin/git-add-hunks.js --review`. If a credential is committed or pushed, rotate it first, then purge history.
