# Security Policy

## Supported versions

Only the latest commit on `main` is supported. This project has no release branches or backports; update by reinstalling:

```bash
npx skills add chachaa10/git-commit-skill --skill git-commit -g
```

## Reporting a vulnerability

Please report privately through GitHub Security Advisories:

<https://github.com/chachaa10/git-commit-skill/security/advisories/new>

Include the affected file or commit, a minimal reproduction, the impact, and a suggested fix if you have one. Never paste a real credential into a report — redact the value and describe its shape instead.

I aim to acknowledge reports within seven days and will coordinate disclosure before publishing details. If you would like credit, say so in the report.

## Scope

In scope:

- `git-commit/SKILL.md` instructions that could lead to unsafe Git actions.
- `git-commit/git-add-hunks.sh` staging behavior, secret checks, and `.secret-ignore` handling.

Out of scope:

- Vulnerabilities in the Agent Skills CLI, agent runtimes, or Git itself — report those upstream.
- Credentials a user commits or pushes before this skill runs.
- Behavior that requires a user to approve a clearly reviewed change.

## Trust notes

This skill runs with the agent's permissions. Review the source before installing or updating.

The secret scanner reports findings but does not block staging. A repo-root `.secret-ignore` can suppress content findings by `path:line (label)`; it cannot suppress secret-named files such as `.env` or `key.pem`.
