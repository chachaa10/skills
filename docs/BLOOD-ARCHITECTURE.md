# `bach`: agentic-first `git diff` / `git add --patch` in Blood

Status: **implemented**. All TypeScript/JavaScript/Node tooling was removed; `git-commit/bin/bach` is a self-contained native Blood binary built from `blood/src/`.

## 1. Blood's existing `git diff` foundation

`anomalyco/blood` ships a substantial **read-only** pure-Blood Git library under `pkg/git`:

| Package / file | What it provides |
| --- | --- |
| `pkg/git/diff.blood` (1042 lines) | `diff_trees`, `diff_tree_to_index`, `diff_index_to_worktree` (racy-git safe), `diff_blobs`, `format_file_patch`, `format_octal_mode`; unified patch rendering via `pkg/diff` |
| `pkg/diff/*` | Myers/measure line diff, `group_hunks`, `stats`, binary detection, `format_unified`, `apply_unified` (patch → bytes), `patch_rows`, `hunk_header` parsing |
| `pkg/git/status.blood` (838 lines) | staged, unstaged, unmerged conflicts, untracked (`-uall`/`-unormal`), `.gitignore` + `.git/info/exclude` via `walk.Ignore` |
| `pkg/git/index/*` | `.git/index` v2–v4 **parser** (SHA-1/SHA-256, v4 prefix compression, optional OIDs/mtimes/`TREE` cache-tree) |
| `pkg/git/object.blood`, `pack.blood` | loose + packed object **reader**, tree/commit/tag parsers, `Oid.hash_object(fmt, kind, payload)` for SHA-1 & SHA-256 |
| `pkg/git/repo.blood`, `refs.blood`, `rev.blood` | repo discovery, refs, rev-parse, commit DAG walk, merge base |

Used via `Dep { name: "git", source: .Blood }`, `Dep { name: "diff", source: .Blood }`, and `Dep { name: "walk", source: .Blood }` in `blood/package.blood`; `package.lock` pins the exact package hashes. `pkg/git` is explicitly read-only, so this repository implements the writer layer on top using `std.compress.deflate.deflate_zlib`, `std.sys.Fs.write_atomic`, `std.sys.Fs.with_lock`, and `std.crypto.Sha256`.

## 2. What the old JS/TS stager needed that Blood lacked

Historical context for the rewrite (old `git-add-hunks.js` + `dist/*.js` are removed from the tree):

| Old module | Responsibility | Implemented in Blood as |
| --- | --- | --- |
| `git.ts` | `git` subprocess wrapper, `repoRoot` | `git.discover` + `git.object.Store` (reads); `write.blood` (writes) |
| `diff.ts` | per-path `git diff`, symlink patches, shape guards, listings | `diff.blood` + `patch.blood` using `git.diff` and `git.status` |
| `paths.ts` | path guardrails, nested-repo / `.git` / conflict / ignore checks | `paths.blood` (`resolve_path`, `is_ignored` via `walk.Ignore`) |
| `line-ids.ts` | `sha256(changed line)[0..8]` + `#N` duplicate suffix | `patch.blood` with the **identical hash**, so IDs remain compatible |
| `selectors.ts` | hunk/line selectors, zero-context slicing, `git apply --cached` | `patch.blood` selectors + `diff.apply_unified` in `stage.blood` |
| `stage.ts` | path/hunk/line staging, dry-run, warnings | `stage.blood` (`plan_add` / `apply_plans`) |
| `review.ts` | `--review` status + diffs | `cli.blood` (`review`) + `diff.blood` |
| `cli.ts` / `message.ts` | flag parsing, `--check-message` | `@derive(cli.Command)` in `cli.blood` |
| `temp.ts` | scratch `.patch` files | **Eliminated** on the normal path: all in-memory `Bytes`/`Vec<str>` |

## 3. Design principles (agentic-first)

1. **One native binary, zero shell-outs on normal repos.** No `git` subprocess, no temp patch files, no color by default. Split-index and sparse-directory repos use `fallback.blood` (see §7.3).
2. **Explicit snapshots.** `diff` takes `--scope worktree|staged|head` and an optional single-path prefix. `add` takes explicit `--paths`, `--hunks`, or `--lines` modes.
3. **Stable, content-addressed selectors.** Patch lines keep the JS ID formula `hex(sha256(line))[0..8]` with `#2`, `#3`, … for duplicates; they survive other staging changes, so agents do not re-list between commits.
4. **Plan → check → apply.** `bach add --dry-run` / `--check` computes the exact patch and resulting blob OID without touching disk; `bach add` executes one atomic transaction. `--format json` returns structured files, line IDs, plans, and warnings.
5. **Safety by default.** No bulk flags (`-A`, `.`, `*`); default exclusions enforced (override with `--allow-excluded`); refuse directories, symlinks in hunk/line mode, submodules, `.git` paths, outside-repo paths, unmerged paths, and `.gitignore`-ignored paths; mode changes stay unstaged with a warning.
6. **Compact output.** `--format compact` (default), `json`, `patch`, `stat`, and `lines` (numbered patch lines with stable IDs); `--list` for hunk listings.

## 4. Package layout

```text
workspace.blood          # Root workspace
blood-lint.json          # Suppressed lint rules for this package
package.lock             # Pinned Blood package hashes
blood/
  package.blood          # Package { name: "bach", caps: [.Env, .Fs, .Process, .Stdio], ffi: Ffi {}, deps: [git, walk, diff] }
  src/
    main.blood           # entry point, repo open, dispatch, exit codes
    cli.blood            # @derive(cli.Command) schemas + compact/JSON encoders + check-message
    model.blood          # Scope, ChangeKind, FileEntry, PatchLine, StagePlan, Fault, exclusions
    paths.blood          # path resolution, guardrails, is_ignored, stat/mode helpers
    patch.blood          # stable line IDs, hunk/line selectors, zero-context patch slicing
    diff.blood           # snapshot builder on pkg/git (worktree, staged, head)
    write.blood          # loose-object writer + .git/index v2/v3/v4 serializer + extension preservation
    stage.blood          # plan_add / apply_plans transaction under index.lock
    fallback.blood       # Git-plumbing compatibility path for split-index / sparse-index repos
    notes.blood          # Conventional Commits release notes from pkg/git commit walk
  test/
    patch_tests.blood
    model_tests.blood
    integration_tests.blood   # real Git fixtures via std.os.temp_dir + std.sys.Process
git-commit/
  SKILL.md               # workflow against bin/bach
  bin/bach               # compiled Blood binary (committed, no install step)
  references/            # MESSAGE.md, RECOVERY.md, SPLITTING.md
scripts/check_bin.blood  # source-fingerprint freshness check + build smoke test (Blood)
git-commit/bin/bach.fingerprint  # committed fingerprint of the sources that produced bin/bach
```

## 5. Core data model (`model.blood`)

```blood
pub enum Scope { Worktree, Staged, Head }
pub enum ChangeKind { Added, Deleted, Modified, TypeChanged, ModeChanged, Binary, Symlink }
pub enum LineKind { Context, Added, Deleted, Meta }
pub struct PatchLine { pub pos: u64, pub id: str, pub kind: LineKind, pub text: str }
pub struct FileEntry {
    pub path: str, pub kind: ChangeKind,
    pub old_mode: u32, pub new_mode: u32,
    pub is_binary: bool, pub added: u64, pub deleted: u64, pub patch: str,
}
pub enum StageMode { Paths, Hunks, Lines }
pub struct StagePlan {
    pub path: str, pub mode: StageMode,
    pub base_oid: Option<git.Oid>, pub result_oid: Option<git.Oid>,
    pub patch: str, pub warnings: Vec<str>, pub exclusions: Vec<str>,
}
pub enum Fault { NotARepo, UnsupportedIndex, BadPath, BadSelector, NoChanges,
                 PatchDoesNotApply, BaseChanged, Conflicts, Io, Usage }
```

JSON output uses `@derive(std.Json)` structs (`JsonResult`, `JsonFile`, `JsonLine`, `JsonPlan`) encoded with `std.json.encode`.

## 6. Commands

```text
bach diff [--scope worktree|staged|head] [--format compact|json|patch|stat|lines] [--path P] [--lines]
bach add [--paths P... | --hunks FILE [N|N-M|all]... | --lines FILE [ID|N|N-M]...]
         [--dry-run] [--check] [--allow-excluded] [--format compact|json|patch] [--list FILE]
bach review [--staged] [--format compact|json]
bach check-message <subject>
bach release-notes --tag <tag> [--previous <tag>]
bach help
```

`diff` builds `Vec<FileEntry>` from `git.diff.diff_index_to_worktree` / `diff_tree_to_index` / `diff_trees` plus `git.status.status` for untracked paths, then renders zero-context unified patches via `git.diff.format_file_patch` and assigns stable line IDs with `std.crypto.Sha256`. `review` adds porcelain status lines to the concatenated patch.

## 7. `add` staging pipeline

### 7.1 Selector → patch → blob

1. `resolve_path` checks empty/newline/absolute/escaping paths, `.git` and nested repositories, conflicts, and `.gitignore` / `.git/info/exclude` rules (`walk.Ignore`).
2. Zero-context patch from `git.diff.format_file_patch(old_data, new_data, 0)`.
3. **Hunk mode**: `resolve_hunks` → `hunk_positions` → `slice_lines` (drops `old mode`/`new mode`; warns that the mode change stays unstaged).
4. **Line mode**: `resolve_lines` by stable ID or `N[-M]` → `slice_lines` (emits headers for every hunk containing a selected line, keeps trailing `\ No newline` markers).
5. `diff.apply_unified(base_blob, selected_patch)` → candidate bytes; `git.Oid.hash_object(fmt, .Blob, candidate)` → `result_oid`. `StagePlan` carries base OID, result OID, selected patch, and warnings, so `--dry-run` does all computation without writes.

### 7.2 Atomic writer (`write.blood`, `stage.blood`)

- **Object writer**: idempotent loose blob write — `deflate_zlib("blob <len>\0" || data)` at `$objects/xx/<rest>` via `std.sys.Fs.write_atomic`.
- **Index writer** preserves the original index version (v2/v3/v4):
  - `inspect_index` parses entry layout (v3 extended flags, v4 prefix-compressed paths), extracts safe optional extension bytes, and flags mandatory `link` / `sdir`.
  - `mutable_index` preserves exact stage-0 entries, stat cache, assume-valid and extended (skip-worktree/intent-to-add) flags. It never re-stats untouched paths — doing so would hide unstaged changes.
  - Serialization sorts by Git byte order, writes v3 extended flags and v4 prefix compression, keeps safe optional extensions (`REUC`, `UNTR`, unknown uppercase), drops invalidated `TREE`/`EOIE`/`IEOT`, and recomputes the trailer checksum.
- **Transaction**: `std.sys.Fs.with_lock("$GIT_DIR/index.lock", .ExclusiveNonBlocking)`, verify base OIDs, write blobs, `std.sys.Fs.write_atomic(repo.index_path(), ...)`, remove `index.lock`. Typed `Fault` errors map to exit code 1 (or 2 for usage/path/selector errors).

### 7.3 Fallback for split-index / sparse-directory repos

`needs_fallback` detects `link` (split-index) and `sdir` (sparse-directory) from raw index bytes. Those repos are routed through `fallback.blood`, which uses Git plumbing (`git diff`, `git apply --cached`, `git add`) while keeping the same CLI, selectors, guardrails, and JSON output. Normal repos stay subprocess-free.

## 8. Verification

`blood pkg lock`, `blood check`, `blood test` (12 tests: unit tests plus real-Git integration tests for stable-ID lines, whole paths with untracked/deletions, v3 extended flags + v4 prefix compression, ignored-path refusal, split-index fallback, and stat-cache preservation), `blood lint`, `blood build bach.main -o git-commit/bin/bach`, and `blood run scripts/check_bin.blood`. Clean-store run: `BLOOD_NO_VERDICT_CACHE=1 blood --db <fresh> test` passes 12/12. Real Git checks: `git diff --cached`, `git status`, `git ls-files -v`, `git fsck`.

## 9. Risks / deliberate limits

- `TREE`, `EOIE`, and `IEOT` are dropped on write; Git regenerates them. All other optional extensions are preserved, and `link`/`sdir` repos use the fallback path.
- `std.crypto` is pre-alpha and unaudited in Blood; line IDs are non-security identifiers and Git OIDs are cross-checked by `git fsck`.
- `std.sys.Fs.with_lock` uses advisory `flock`; Windows support needs checking before claiming cross-platform parity.
