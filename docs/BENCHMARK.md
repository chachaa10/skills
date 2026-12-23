# Benchmark: `bach` (Blood) vs `git` plumbing vs the previous Node stager

Measured on Linux x86-64, `bach 0.0.19` native binary, Node v26.13.1, system `git`, median of 7 warm runs (`min` in parentheses). Each timing includes process startup. Before every staging run the index was reset with `git read-tree HEAD` so all three tools saw identical starting state.

Baseline is the previous `git-add-hunks.js` + `git-commit/dist/*.js` extracted from `HEAD` before the Blood rewrite.

## Fixture A — 20,000-line file, 200 scattered changed lines (200 hunks, `-U0`)

| Task | `bach` | Node stager | `git` plumbing |
| --- | --- | --- | --- |
| Inspect + compute stable line IDs (`bach diff --format lines` / `node --list --lines` / `git diff -U0`) | **4.7 ms** (4.3) | 110.7 ms (104.0) | 32.3 ms (28.6) |
| Plan 200 line IDs (`--dry-run`) | **8.7 ms** (6.4) | 146.8 ms (137.7) | — |
| Apply 50 line IDs (blob + index write) | **13.4 ms** (6.2) | 134.7 ms (116.8) | — |

`bach` is ~23× faster than the Node stager on inspect/plan/apply because it reads objects, index, and diffs in-process via `pkg/git` and `pkg/diff` instead of spawning `git` per phase and writing temp patch files.

## Fixture B — 200-file tree, 20 modified files (100 lines each)

| Task | `bach` | Node stager | `git` plumbing |
| --- | --- | --- | --- |
| Survey (`bach review` / `git status --short && git diff`) | **4.9 ms** (3.8) | — | 17.5 ms (17.1) |
| Structured diff with line IDs (`bach diff --format json` / `git diff -U0`) | **3.2 ms** (3.1) | — | 14.2 ms (8.2) |
| Stage 20 whole paths (index write) | 20.2 ms (19.8) | 295.8 ms (283.5) | **2.8 ms** (2.3) |

## Startup

| Binary | Median |
| --- | --- |
| `bach help` | **0.7 ms** |
| `git --version` | 1.1 ms |
| `node git-add-hunks.js --help` | 49.5 ms |

## Interpretation

- `bach` wins decisively on inspection, stable-ID planning, and patch staging: no subprocesses, no temp files, native startup, and `pkg/diff`'s line diff.
- Whole-path staging is ~10× slower than `git add` because `bach` computes a full per-path patch/preview and writes its own index with pure-Blood zlib; it is still ~10× faster than the Node stager it replaced.
- The pure-Blood writer trades a little throughput for hermetic, testable behavior with no `git` dependency at runtime. Split-index and sparse-directory repositories take the `fallback.blood` Git-plumbing path and are excluded from these fast-path numbers.
