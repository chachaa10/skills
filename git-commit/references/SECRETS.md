# Secrets

The stager is the source of truth for findings. Act on its report without reading the matched value.

- Keep secret-named files out of the index. The stager's `isSecretFile` check in `src/secrets.ts` names them.
- Filenames are not enough. `CONTENT_SIGNATURES` and `SECRET_RE` in `src/config.ts` report high-confidence whole-file findings and suspicious staged lines. The stager never prints a matched value; treat both reports as authoritative and never echo, quote, or ask for a value.
- Unknown formats are still redacted when a line holds a long opaque token or a credential-ish assignment; the warning reports line numbers only.
- `bin/git-add-hunks.js --review` applies the same redaction to every inspected diff and withholds content for files with a secret name or content finding. Raw diff and untracked-file reads stay out of this skill.
- Keep false positives out with a repo-root `.secret-ignore`: one extended regular expression per line, matched against `path:line (label)`, with `#` comments. `loadSecretIgnores` in `src/secrets.ts` and `bin/git-add-hunks.js --help` are the source of truth for the format and examples. It suppresses content findings only: filename findings and `[REDACTED]` lines remain.
- A secret in an added line stays unstaged with a loud warning. A secret already in history counts as leaked and needs rotation; committing its removal is fine. A placeholder such as `password: changeme` in a test commits fine.
- A real secret overrides any staging instruction, including "commit what I staged".
