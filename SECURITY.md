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
- `git-commit/bin/git-add-hunks.js`, `git-commit/src/`, and committed `git-commit/dist/` staging behavior, secret checks, diff redaction, and `.secret-ignore` handling.

Out of scope:

- Vulnerabilities in the Agent Skills CLI, agent runtimes, or Git itself — report those upstream.
- Credentials a user commits or pushes before this skill runs.
- Behavior that requires a user to approve a clearly reviewed change.

## Trust notes

This skill runs with the agent's permissions and needs Node.js 24.12+; users need no install or build step. Review the source before installing or updating.

The stager checks every staged path for secret-like filenames and high-confidence content signatures. Findings are reported without values as `path:line (label)`; staging is not blocked, so the agent must leave a reported secret unstaged.

Printed diffs are sanitized: lines matching `SECRET_RE` or a content signature, or holding a long opaque token (including a credential-ish assignment), become `[REDACTED]`; files with a secret name or non-allowlisted content finding are withheld entirely. The skill documents `git-commit/bin/git-add-hunks.js --review` as the only way to inspect changes, so raw diff and untracked-file contents do not enter the conversation.

A repo-root `.secret-ignore` can suppress content findings by `path:line (label)`, including whole-file withholding for that finding. It cannot suppress name-based findings such as `.env` or `key.pem`, or the line-level redaction. The format and anchored examples are in the README's False positives section. If a credential is committed or pushed, rotate it first, then purge history.
