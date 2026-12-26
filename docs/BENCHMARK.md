# Benchmark: `bach` (Blood) vs `git` plumbing vs the previous Node stager

Measured on Linux x86-64, `bach` native binary built with Blood 0.0.20 (the pinned toolchain at measurement time; the repo now pins 0.0.23 and these numbers have not been re-measured), Node v26.13.1, system `git`, median of 7 warm runs (`min` in parentheses). Each timing includes process startup. Before every staging run the index was reset with `git read-tree HEAD` so all three tools saw identical starting state.

Baseline is the previous `git-add-hunks.js` + `git-commit/dist/*.js` extracted from `HEAD` before the Blood rewrite.

## Fixture A — 20,000-line file, 200 scattered changed lines (200 hunks, `-U0`)

| Task | `bach` | Node stager | `git` plumbing |
| --- | --- | --- | --- |
| Inspect + compute stable line IDs (`bach diff --format lines` / `node --list --lines` / `git diff -U0`) | **8.7 ms** (6.6) | 140.4 ms (128.3) | 36.5 ms (29.7) |
| Plan 200 line IDs (`--dry-run`) | **9.5 ms** (7.7) | 159.9 ms (154.5) | — |
| Apply 50 line IDs (blob + index write) | **8.4 ms** (7.9) | 158.0 ms (141.0) | — |

`bach` is ~16× faster than the Node stager on inspect/plan/apply because it reads objects, index, and diffs in-process via `pkg/git` and `pkg/diff` instead of spawning `git` per phase and writing temp patch files.

## Fixture B — 200-file tree, 20 modified files (100 lines each)

| Task | `bach` | Node stager | `git` plumbing |
| --- | --- | --- | --- |
| Survey (`bach review` / `git status --short && git diff`) | **6.3 ms** (5.4) | — | 19.5 ms (18.5) |
| Structured diff with line IDs (`bach diff --format json` / `git diff -U0`) | **4.0 ms** (3.7) | — | 11.8 ms (9.4) |
| Stage 20 whole paths (index write) | 26.0 ms (24.6) | 370.8 ms (334.1) | **3.0 ms** (2.7) |

## Startup

| Binary | Median |
| --- | --- |
| `bach help` | **1.1 ms** |
| `git --version` | 1.7 ms |
| `node git-add-hunks.js --help` | 75.4 ms |

## Interpretation

- `bach` wins decisively on inspection, stable-ID planning, and patch staging: no subprocesses, no temp files, native startup, and `pkg/diff`'s line diff.
- Whole-path staging is ~10× slower than `git add` because `bach` computes a full per-path patch/preview and writes its own index with pure-Blood zlib; it is still ~10× faster than the Node stager it replaced.
- The pure-Blood writer trades a little throughput for hermetic, testable behavior with no `git` dependency at runtime. Split-index and sparse-directory repositories take the `fallback.blood` Git-plumbing path and are excluded from these fast-path numbers.
