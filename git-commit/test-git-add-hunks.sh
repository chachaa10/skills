#!/usr/bin/env bash
#
# test-git-add-hunks.sh - comprehensive tests for git-add-hunks.sh.
#
# Runs in isolated temporary repositories. Prints TAP-like output and exits
# non-zero when any assertion fails.
#
set -Eeuo pipefail

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
SUBJECT="$SCRIPT_DIR/git-add-hunks.sh"

TESTS=0
FAILS=0
TMP_ROOT=$(mktemp -d)
CUR_RC=0
CUR_OUT=""
CUR_ERR=""

cleanup() {
    if [[ -n "$TMP_ROOT" && -d "$TMP_ROOT" ]]; then
        rm -rf -- "$TMP_ROOT"
    fi
    return 0
}
trap cleanup EXIT

pass() {
    TESTS=$((TESTS + 1))
    printf 'ok %d - %s\n' "$TESTS" "$1"
}

fail() {
    TESTS=$((TESTS + 1))
    FAILS=$((FAILS + 1))
    printf 'not ok %d - %s\n' "$TESTS" "$1"
    if (( $# > 1 )); then
        printf '  %s\n' "$2"
    fi
    return 0
}

init_repo() {
    local repo=$1
    mkdir -p "$repo"
    git -C "$repo" init -q
    git -C "$repo" config user.email test@example.com
    git -C "$repo" config user.name Test
}

new_repo() {
    local repo
    repo=$(mktemp -d "$TMP_ROOT/repo.XXXXXX")
    init_repo "$repo"
    printf '%s\n' "$repo"
}

commit_all() {
    local repo=$1
    local msg=${2:-seed}
    git -C "$repo" add -A
    git -C "$repo" commit -qm "$msg"
}

run_subject() {
    local repo=$1
    shift
    set +e
    ( cd "$repo" && "$SUBJECT" "$@" ) >"$TMP_ROOT/out" 2>"$TMP_ROOT/err"
    CUR_RC=$?
    set -e
    CUR_OUT=$(<"$TMP_ROOT/out")
    CUR_ERR=$(<"$TMP_ROOT/err")
}

assert_rc() {
    local want=$1 name=$2
    if (( CUR_RC == want )); then
        pass "$name"
    else
        fail "$name" "expected rc $want, got $CUR_RC; stderr: $CUR_ERR"
    fi
}

assert_out_has() {
    local needle=$1 name=$2
    if [[ "$CUR_OUT" == *"$needle"* ]]; then
        pass "$name"
    else
        fail "$name" "stdout missing '$needle'; stdout: $CUR_OUT"
    fi
}

assert_out_lacks() {
    local needle=$1 name=$2
    if [[ "$CUR_OUT" != *"$needle"* ]]; then
        pass "$name"
    else
        fail "$name" "stdout unexpectedly has '$needle'; stdout: $CUR_OUT"
    fi
}

assert_err_has() {
    local needle=$1 name=$2
    if [[ "$CUR_ERR" == *"$needle"* ]]; then
        pass "$name"
    else
        fail "$name" "stderr missing '$needle'; stderr: $CUR_ERR"
    fi
}

assert_err_lacks() {
    local needle=$1 name=$2
    if [[ "$CUR_ERR" != *"$needle"* ]]; then
        pass "$name"
    else
        fail "$name" "stderr unexpectedly has '$needle'; stderr: $CUR_ERR"
    fi
}

staged() {
    git -c color.ui=false -C "$1" diff --no-ext-diff --no-textconv --staged
}

unstaged() {
    git -c color.ui=false -C "$1" diff --no-ext-diff --no-textconv
}

assert_staged_has() {
    local repo=$1 needle=$2 name=$3
    if [[ "$(staged "$repo")" == *"$needle"* ]]; then
        pass "$name"
    else
        fail "$name" "staged diff missing '$needle'; diff: $(staged "$repo")"
    fi
}

assert_staged_lacks() {
    local repo=$1 needle=$2 name=$3
    if [[ "$(staged "$repo")" != *"$needle"* ]]; then
        pass "$name"
    else
        fail "$name" "staged diff unexpectedly has '$needle'"
    fi
}

assert_unstaged_has() {
    local repo=$1 needle=$2 name=$3
    if [[ "$(unstaged "$repo")" == *"$needle"* ]]; then
        pass "$name"
    else
        fail "$name" "unstaged diff missing '$needle'"
    fi
}

assert_unstaged_empty() {
    local repo=$1 name=$2
    if [[ -z "$(unstaged "$repo")" ]]; then
        pass "$name"
    else
        fail "$name" "unstaged diff is not empty: $(unstaged "$repo")"
    fi
}

assert_staged_empty() {
    local repo=$1 name=$2
    if [[ -z "$(staged "$repo")" ]]; then
        pass "$name"
    else
        fail "$name" "staged diff is not empty: $(staged "$repo")"
    fi
}

assert_status_has() {
    local repo=$1 needle=$2 name=$3
    if [[ "$(git -C "$repo" status --short --untracked-files=all)" == *"$needle"* ]]; then
        pass "$name"
    else
        fail "$name" "status missing '$needle'; status: $(git -C "$repo" status --short --untracked-files=all)"
    fi
}

assert_mode() {
    local repo=$1 path=$2 want=$3 name=$4
    local got
    got=$(git -C "$repo" ls-files --stage -- "$path" | awk '{print $1}')
    if [[ "$got" == "$want" ]]; then
        pass "$name"
    else
        fail "$name" "expected mode $want, got '$got'"
    fi
}

# ------------------------------------------------------------------ core

test_core_tracked() {
    local repo
    repo=$(new_repo)
    seq 1 30 | sed 's/^/line /' > "$repo/f.txt"
    commit_all "$repo"
    sed -i 's/^line 2$/line 2 fixed/' "$repo/f.txt"
    sed -i 's/^line 25$/line 25 feature/' "$repo/f.txt"

    run_subject "$repo" --list f.txt
    assert_rc 0 "tracked: list rc"
    assert_out_has "hunks: 2" "tracked: list count"
    assert_err_lacks "warning" "tracked: list has no warning"

    run_subject "$repo" f.txt 1
    assert_rc 0 "tracked: stage hunk 1 rc"
    assert_staged_has "$repo" "+line 2 fixed" "tracked: hunk 1 staged"
    assert_staged_lacks "$repo" "+line 25 feature" "tracked: hunk 2 not staged"
    assert_unstaged_has "$repo" "+line 25 feature" "tracked: hunk 2 remains"

    run_subject "$repo" --list f.txt
    assert_out_has "hunks: 1" "tracked: re-list after staging"
    run_subject "$repo" f.txt 1
    assert_rc 0 "tracked: stage remaining rc"
    assert_staged_has "$repo" "+line 25 feature" "tracked: remaining staged"
    assert_unstaged_empty "$repo" "tracked: no unstaged changes left"
}

test_core_close_changes() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\nc\nd\ne\nf\ng\nh\n' > "$repo/f.txt"
    commit_all "$repo"
    printf 'a\nB\nc\nd\ne\nF\ng\nh\n' > "$repo/f.txt"

    run_subject "$repo" --list f.txt
    assert_out_has "hunks: 2" "close changes: default context splits hunks"

    run_subject "$repo" f.txt 2
    assert_rc 0 "close changes: stage second hunk"
    assert_staged_has "$repo" "+F" "close changes: second hunk staged"
    assert_staged_lacks "$repo" "+B" "close changes: first hunk not staged"
}

test_core_selectors() {
    local repo
    repo=$(new_repo)
    seq 1 30 | sed 's/^/line /' > "$repo/f.txt"
    commit_all "$repo"
    sed -i 's/^line 2$/line 2 a/; s/^line 15$/line 15 b/; s/^line 28$/line 28 c/' "$repo/f.txt"

    run_subject "$repo" f.txt 1-2
    assert_rc 0 "selectors: range rc"
    assert_staged_has "$repo" "+line 2 a" "selectors: range includes first"
    assert_staged_has "$repo" "+line 15 b" "selectors: range includes second"
    assert_staged_lacks "$repo" "+line 28 c" "selectors: range excludes third"
    git -C "$repo" reset -q

    run_subject "$repo" f.txt 1 3
    assert_rc 0 "selectors: non-contiguous rc"
    assert_staged_has "$repo" "+line 2 a" "selectors: non-contiguous first"
    assert_staged_has "$repo" "+line 28 c" "selectors: non-contiguous third"
    assert_staged_lacks "$repo" "+line 15 b" "selectors: non-contiguous skips middle"
    git -C "$repo" reset -q

    run_subject "$repo" f.txt 3 1
    assert_rc 0 "selectors: reversed order rc"
    assert_staged_has "$repo" "+line 2 a" "selectors: reversed first"
    assert_staged_has "$repo" "+line 28 c" "selectors: reversed third"
    git -C "$repo" reset -q

    run_subject "$repo" f.txt 1 1
    assert_rc 0 "selectors: duplicate rc"
    assert_out_has "staged 1 hunk" "selectors: duplicate deduped"
    git -C "$repo" reset -q

    run_subject "$repo" --all f.txt
    assert_rc 0 "selectors: all rc"
    assert_staged_has "$repo" "+line 2 a" "selectors: all first"
    assert_staged_has "$repo" "+line 15 b" "selectors: all second"
    assert_staged_has "$repo" "+line 28 c" "selectors: all third"
}

test_core_invalid_selectors() {
    local repo
    repo=$(new_repo)
    seq 1 10 | sed 's/^/line /' > "$repo/f.txt"
    commit_all "$repo"
    sed -i 's/^line 2$/line 2 fixed/' "$repo/f.txt"

    run_subject "$repo" f.txt 0
    assert_rc 1 "invalid: zero rc"
    assert_err_has "out of range" "invalid: zero message"

    run_subject "$repo" f.txt 2
    assert_rc 1 "invalid: out of range rc"

    run_subject "$repo" f.txt 5-2
    assert_rc 1 "invalid: reversed range rc"
    assert_err_has "invalid hunk range" "invalid: reversed range message"

    run_subject "$repo" f.txt 1-5
    assert_rc 1 "invalid: range past end rc"

    run_subject "$repo" --hunks f.txt x
    assert_rc 1 "invalid: non-numeric rc"
    assert_err_has "invalid hunk selector" "invalid: non-numeric message"

    run_subject "$repo" --hunks f.txt ""
    assert_rc 1 "invalid: empty selector rc"
}

# ------------------------------------------------------------------ context

test_context() {
    local repo
    repo=$(new_repo)
    seq 1 20 | sed 's/^/line /' > "$repo/f.txt"
    commit_all "$repo"
    sed -i 's/^line 5$/line 5 fixed/' "$repo/f.txt"

    run_subject "$repo" --list -c 1 f.txt
    assert_rc 0 "context: list -c 1 rc"
    assert_out_has "line 4" "context: -c 1 includes context"

    run_subject "$repo" --list --context=2 f.txt
    assert_rc 0 "context: --context=2 rc"

    run_subject "$repo" -c 2 f.txt 1
    assert_rc 0 "context: apply with context 2"
    assert_staged_has "$repo" "+line 5 fixed" "context: applied change staged"
    git -C "$repo" reset -q

    run_subject "$repo" --list -c 08 f.txt
    assert_rc 0 "context: leading-zero value rc"
    assert_err_lacks "value too great" "context: leading zero is decimal"

    run_subject "$repo" --list -c 0 f.txt
    assert_rc 0 "context: zero rc"

    run_subject "$repo" --list -c x f.txt
    assert_rc 1 "context: non-numeric rc"
    assert_err_has "context" "context: non-numeric message"

    run_subject "$repo" --list -c
    assert_rc 1 "context: missing value rc"
    assert_err_has "requires a value" "context: missing value message"

    run_subject "$repo" --list -c -1 f.txt
    assert_rc 1 "context: negative rc"
}

# ------------------------------------------------------------------ untracked

test_untracked() {
    local repo
    repo=$(new_repo)
    seq 1 10 | sed 's/^/line /' > "$repo/new.txt"

    run_subject "$repo" --list new.txt
    assert_rc 0 "untracked: list rc"
    assert_err_has "untracked file" "untracked: list warns"
    assert_out_has "hunks: 1" "untracked: one hunk"

    run_subject "$repo" new.txt 1
    assert_rc 0 "untracked: stage rc"
    assert_staged_has "$repo" "+line 1" "untracked: content staged"
    assert_status_has "$repo" "A  new.txt" "untracked: file added"
    if [[ -f "$repo/new.txt" ]]; then pass "untracked: worktree intact"; else fail "untracked: worktree intact"; fi

    local repo2
    repo2=$(new_repo)
    : > "$repo2/empty.txt"
    run_subject "$repo2" --list empty.txt
    assert_rc 1 "untracked empty: rc"
    assert_err_has "no textual hunks" "untracked empty: message"

    local repo3
    repo3=$(new_repo)
    printf '#!/bin/sh\necho hi\n' > "$repo3/run.sh"
    chmod +x "$repo3/run.sh"
    run_subject "$repo3" run.sh 1
    assert_rc 0 "untracked executable: rc"
    assert_mode "$repo3" run.sh 100755 "untracked executable: mode preserved"

    local repo4
    repo4=$(new_repo)
    seq 1 5 | sed 's/^/line /' > "$repo4/intent.txt"
    git -C "$repo4" add -N intent.txt
    run_subject "$repo4" --list intent.txt
    assert_rc 0 "intent-to-add: list rc"
    assert_err_lacks "untracked file" "intent-to-add: no untracked warning"
    run_subject "$repo4" intent.txt 1
    assert_rc 0 "intent-to-add: stage rc"
    assert_staged_has "$repo4" "+line 1" "intent-to-add: content staged"

    local repo5
    repo5=$(new_repo)
    mkdir -p "$repo5/src"
    seq 1 5 | sed 's/^/line /' > "$repo5/src/new.txt"
    run_subject "$repo5" src/new.txt 1
    assert_rc 0 "untracked subdir: rc"
    assert_status_has "$repo5" "A  src/new.txt" "untracked subdir: added"
}

# ------------------------------------------------------------------ state

test_index_state() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\nc\nd\ne\nf\n' > "$repo/f.txt"
    commit_all "$repo"
    printf 'a\nB\nc\nd\ne\nf\n' > "$repo/f.txt"
    git -C "$repo" add f.txt
    printf 'a\nB\nc\nd\nE\nf\n' > "$repo/f.txt"

    run_subject "$repo" --list f.txt
    assert_rc 0 "partial: list rc"
    assert_out_has "hunks: 1" "partial: only unstaged hunk listed"
    assert_out_lacks "B" "partial: staged hunk not listed"

    run_subject "$repo" f.txt 1
    assert_rc 0 "partial: stage rc"
    assert_staged_has "$repo" "+B" "partial: earlier staged change retained"
    assert_staged_has "$repo" "+E" "partial: new change staged"
    assert_unstaged_empty "$repo" "partial: nothing unstaged"

    local repo2
    repo2=$(new_repo)
    printf 'a\nb\n' > "$repo2/f.txt"
    commit_all "$repo2"
    run_subject "$repo2" --list f.txt
    assert_rc 1 "no changes: rc"
    assert_err_has "no unstaged changes" "no changes: message"

    printf 'a\nB\n' > "$repo2/f.txt"
    git -C "$repo2" add f.txt
    run_subject "$repo2" --list f.txt
    assert_rc 1 "only staged: rc"
    assert_err_has "no unstaged changes" "only staged: message"
}

test_unborn_branch() {
    local repo
    repo=$(new_repo)
    seq 1 5 | sed 's/^/line /' > "$repo/f.txt"
    run_subject "$repo" f.txt 1
    assert_rc 0 "unborn: stage rc"
    assert_staged_has "$repo" "+line 1" "unborn: content staged"
    assert_status_has "$repo" "A  f.txt" "unborn: file added"

    local repo2
    repo2=$(new_repo)
    seq 1 5 | sed 's/^/line /' > "$repo2/f.txt"
    git -C "$repo2" add -N f.txt
    run_subject "$repo2" f.txt 1
    assert_rc 0 "unborn intent: stage rc"
    assert_staged_has "$repo2" "+line 1" "unborn intent: content staged"
}

# ------------------------------------------------------------------ modes

test_modes() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\nc\n' > "$repo/f.txt"
    commit_all "$repo"
    chmod +x "$repo/f.txt"

    run_subject "$repo" --list f.txt
    assert_rc 1 "mode only: rc"
    assert_err_has "no textual hunks" "mode only: message"
    assert_staged_empty "$repo" "mode only: index unchanged"

    local repo2
    repo2=$(new_repo)
    printf 'a\nb\nc\n' > "$repo2/f.txt"
    commit_all "$repo2"
    chmod +x "$repo2/f.txt"
    sed -i 's/^b$/B/' "$repo2/f.txt"

    run_subject "$repo2" --list f.txt
    assert_rc 0 "mode+content: list rc"
    assert_err_has "mode change" "mode+content: warns"
    run_subject "$repo2" f.txt 1
    assert_rc 0 "mode+content: stage rc"
    assert_staged_has "$repo2" "+B" "mode+content: content staged"
    assert_mode "$repo2" f.txt 100644 "mode+content: index mode unchanged"
    if [[ -x "$repo2/f.txt" ]]; then pass "mode+content: worktree mode unchanged"; else fail "mode+content: worktree mode unchanged"; fi

    local repo3
    repo3=$(new_repo)
    printf '#!/bin/sh\necho one\n' > "$repo3/run.sh"
    chmod +x "$repo3/run.sh"
    commit_all "$repo3"
    sed -i 's/echo one/echo two/' "$repo3/run.sh"
    run_subject "$repo3" run.sh 1
    assert_rc 0 "executable content: rc"
    assert_staged_has "$repo3" "+echo two" "executable content: staged"
    assert_mode "$repo3" run.sh 100755 "executable content: mode preserved"
}

# ------------------------------------------------------------------ file types

test_binary() {
    local repo
    repo=$(new_repo)
    printf '\0\1\2' > "$repo/b.bin"
    commit_all "$repo"
    printf '\0\1\3' > "$repo/b.bin"

    run_subject "$repo" --list b.bin
    assert_rc 1 "binary tracked: rc"
    assert_err_has "no textual hunks" "binary tracked: message"
    assert_staged_empty "$repo" "binary tracked: index unchanged"

    local repo2
    repo2=$(new_repo)
    printf '\0\1\2' > "$repo2/new.bin"
    run_subject "$repo2" --list new.bin
    assert_rc 1 "binary untracked: rc"
    assert_err_has "no textual hunks" "binary untracked: message"
}

test_special_files() {
    local repo
    repo=$(new_repo)
    mkfifo "$repo/pipe.fifo"
    run_subject "$repo" --list pipe.fifo
    assert_rc 1 "special file: FIFO rc"
    assert_err_has "not a regular file" "special file: FIFO message"
    assert_staged_empty "$repo" "special file: FIFO index unchanged"
}

test_symlinks() {
    local repo
    repo=$(new_repo)
    printf 'target\n' > "$repo/target"
    ln -s target "$repo/link"
    commit_all "$repo"
    ln -sfn target2 "$repo/link"

    run_subject "$repo" --list link
    assert_rc 1 "symlink: list refuses"
    assert_err_has "stage it whole" "symlink: list message"

    run_subject "$repo" link
    assert_rc 0 "symlink: whole rc"
    assert_staged_has "$repo" "+target2" "symlink: target staged"
    assert_mode "$repo" link 120000 "symlink: mode preserved"

    local repo2
    repo2=$(new_repo)
    printf 'target\n' > "$repo2/target"
    ln -s target "$repo2/newlink"
    run_subject "$repo2" newlink
    assert_rc 0 "symlink new: whole rc"
    assert_mode "$repo2" newlink 120000 "symlink new: mode preserved"
}

test_whole_symlink_edges() {
    local repo
    repo=$(new_repo)
    mkdir -p "$repo/targetdir"
    ln -s targetdir "$repo/dirlink"
    ln -s missing "$repo/broken"

    run_subject "$repo" dirlink
    assert_rc 0 "whole symlink: dir link rc"
    assert_status_has "$repo" "A  dirlink" "whole symlink: dir link staged"
    assert_mode "$repo" dirlink 120000 "whole symlink: dir link mode"

    run_subject "$repo" broken
    assert_rc 0 "whole symlink: broken rc"
    assert_status_has "$repo" "A  broken" "whole symlink: broken staged"
    assert_mode "$repo" broken 120000 "whole symlink: broken mode"
}

test_deletion_and_rename() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\nc\n' > "$repo/f.txt"
    commit_all "$repo"
    rm "$repo/f.txt"

    run_subject "$repo" --list f.txt
    assert_rc 1 "deletion: rc"
    assert_err_has "deleted file" "deletion: message"
    assert_staged_empty "$repo" "deletion: index unchanged"

    local repo2
    repo2=$(new_repo)
    printf 'a\nb\nc\n' > "$repo2/old.txt"
    commit_all "$repo2"
    git -C "$repo2" mv old.txt new.txt
    sed -i 's/^b$/B/' "$repo2/new.txt"

    run_subject "$repo2" new.txt 1
    assert_rc 0 "staged rename: stage rc"
    assert_staged_has "$repo2" "+B" "staged rename: content staged"
    assert_staged_has "$repo2" "rename from old.txt" "staged rename: rename retained"
}

test_known_limitation_unstaged_rename() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\nc\n' > "$repo/old.txt"
    commit_all "$repo"
    mv "$repo/old.txt" "$repo/new.txt"

    run_subject "$repo" new.txt 1
    assert_rc 0 "unstaged rename: new file stage rc"
    assert_status_has "$repo" "A  new.txt" "unstaged rename: new file added"
    assert_status_has "$repo" " D old.txt" "unstaged rename: deletion remains (known limitation)"
}

# ------------------------------------------------------------------ paths

test_paths() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\nc\n' > "$repo/a b.txt"
    commit_all "$repo"
    sed -i 's/^b$/B/' "$repo/a b.txt"
    run_subject "$repo" "a b.txt" 1
    assert_rc 0 "path: space rc"
    assert_staged_has "$repo" "+B" "path: space staged"

    local tabname=$'a\tb.txt'
    printf 'a\nb\nc\n' > "$repo/$tabname"
    git -C "$repo" add -- "$tabname"
    git -C "$repo" commit -qm tab
    sed -i 's/^b$/B/' "$repo/$tabname"
    run_subject "$repo" "$tabname" 1
    assert_rc 0 "path: tab rc"
    assert_staged_has "$repo" "+B" "path: tab staged"

    local globname='a[1]*.txt'
    printf 'a\nb\nc\n' > "$repo/$globname"
    git -C "$repo" add -- "$globname"
    git -C "$repo" commit -qm glob
    sed -i 's/^b$/B/' "$repo/$globname"
    run_subject "$repo" "$globname" 1
    assert_rc 0 "path: glob chars rc"
    assert_staged_has "$repo" "+B" "path: glob chars staged"

    printf 'a\nb\nc\n' > "$repo/héllo.txt"
    git -C "$repo" add -- "héllo.txt"
    git -C "$repo" commit -qm unicode
    sed -i 's/^b$/B/' "$repo/héllo.txt"
    run_subject "$repo" "héllo.txt" 1
    assert_rc 0 "path: unicode rc"
    assert_staged_has "$repo" "+B" "path: unicode staged"

    printf 'a\nb\nc\n' > "$repo/-dash.txt"
    git -C "$repo" add -- -dash.txt
    git -C "$repo" commit -qm dash
    sed -i 's/^b$/B/' "$repo/-dash.txt"
    run_subject "$repo" -- -dash.txt 1
    assert_rc 0 "path: dash rc"
    assert_staged_has "$repo" "+B" "path: dash staged"

    mkdir -p "$repo/sub"
    printf 'a\nb\nc\n' > "$repo/sub/f.txt"
    git -C "$repo" add sub/f.txt
    git -C "$repo" commit -qm sub
    sed -i 's/^b$/B/' "$repo/sub/f.txt"
    run_subject "$repo" ./sub/../sub/f.txt 1
    assert_rc 0 "path: dot segments rc"
    assert_staged_has "$repo" "+B" "path: dot segments staged"
    git -C "$repo" reset -q

    run_subject "$repo" "$repo/sub/f.txt" 1
    assert_rc 0 "path: absolute rc"
    assert_staged_has "$repo" "+B" "path: absolute staged"

    run_subject "$repo" --list ../outside.txt
    assert_rc 1 "path: outside rc"
    assert_err_has "outside the repository" "path: outside message"

    run_subject "$repo" --list sub
    assert_rc 1 "path: directory rc"
    assert_err_has "directory" "path: directory message"

    run_subject "$repo" --list nope.txt
    assert_rc 1 "path: missing rc"
    assert_err_has "does not exist" "path: missing message"

    local newline=$'bad\nname.txt'
    printf 'a\n' > "$repo/$newline"
    run_subject "$repo" --list "$newline"
    assert_rc 1 "path: newline rc"
    assert_err_has "newlines" "path: newline message"

    run_subject "$repo" --list ""
    assert_rc 1 "path: empty rc"
    assert_err_has "empty file path" "path: empty message"

    run_subject "$repo" --list .git/config
    assert_rc 1 "path: .git rc"
    assert_err_has ".git" "path: .git message"

    local repo2
    repo2=$(new_repo)
    printf 'node_modules/\n' > "$repo2/.gitignore"
    commit_all "$repo2"
    printf 'node_modules/\ndist/\n' > "$repo2/.gitignore"
    run_subject "$repo2" .gitignore 1
    assert_rc 0 "path: .gitignore allowed"
    assert_staged_has "$repo2" "+dist/" "path: .gitignore staged"

    local repo3
    repo3=$(new_repo)
    mkdir -p "$repo3/sub"
    printf 'gitdir: /nowhere\n' > "$repo3/sub/.git"
    run_subject "$repo3" --list sub/.git
    assert_rc 1 "path: nested .git rc"
    assert_err_has ".git" "path: nested .git message"

    local repo4
    repo4=$(new_repo)
    mkdir -p "$TMP_ROOT/outside-dir"
    printf 'a\nb\n' > "$TMP_ROOT/outside-dir/f.txt"
    ln -s "$TMP_ROOT/outside-dir" "$repo4/linkdir"
    run_subject "$repo4" --list linkdir/f.txt
    assert_rc 1 "path: symlink outside rc"
    assert_err_has "outside" "path: symlink outside message"

    local repo5
    repo5=$(new_repo)
    printf 'ignored/\n' > "$repo5/.gitignore"
    mkdir -p "$repo5/ignored"
    printf 'a\n' > "$repo5/ignored/f.txt"
    run_subject "$repo5" --list ignored/f.txt
    assert_rc 1 "path: ignored rc"
    assert_err_has "ignored" "path: ignored message"

    local repo6
    repo6=$(new_repo)
    local name
    for name in 'a\b.txt' 'a"b.txt' 'a$b.txt'; do
        printf 'a\nb\n' > "$repo6/$name"
        git -C "$repo6" add -- "$name"
        git -C "$repo6" commit -qm "seed $name"
        printf 'a\nB\n' > "$repo6/$name"
        run_subject "$repo6" -- "$name" 1
        assert_rc 0 "path: special chars [$name] rc"
        assert_staged_has "$repo6" "+B" "path: special chars [$name] staged"
        git -C "$repo6" commit -qm "stage $name"
    done
}

test_paths_environment() {
    local repo="$TMP_ROOT/repo with space"
    init_repo "$repo"
    printf 'a\nb\n' > "$repo/f.txt"
    commit_all "$repo"
    sed -i 's/^b$/B/' "$repo/f.txt"
    run_subject "$repo" f.txt 1
    assert_rc 0 "repo path with space: rc"
    assert_staged_has "$repo" "+B" "repo path with space: staged"
    git -C "$repo" reset -q

    local linkrepo="$TMP_ROOT/linked repo"
    ln -s "$repo" "$linkrepo"
    run_subject "$linkrepo" f.txt 1
    assert_rc 0 "symlinked repo: rc"
    assert_staged_has "$repo" "+B" "symlinked repo: staged"

    local wt="$TMP_ROOT/worktree"
    local repo2
    repo2=$(new_repo)
    printf 'a\nb\n' > "$repo2/f.txt"
    commit_all "$repo2"
    git -C "$repo2" worktree add -q -b wtbranch "$wt"
    sed -i 's/^b$/B/' "$wt/f.txt"
    run_subject "$wt" f.txt 1
    assert_rc 0 "linked worktree: rc"
    assert_staged_has "$wt" "+B" "linked worktree: staged"
}

# ------------------------------------------------------------------ parsing

test_nested_repo() {
    local outer
    outer=$(new_repo)
    local inner="$outer/sub"
    init_repo "$inner"
    printf 'a\nb\n' > "$inner/f.txt"
    commit_all "$inner"
    printf 'a\nB\n' > "$inner/f.txt"

    run_subject "$outer" --list sub/f.txt
    assert_rc 1 "nested repo: rc"
    assert_err_has "nested repository" "nested repo: message"
    assert_staged_empty "$outer" "nested repo: index unchanged"
}

test_parser_content_lines() {
    local repo
    repo=$(new_repo)
    printf 'before\n@@ -1 +1 @@\nafter\n' > "$repo/f.txt"
    commit_all "$repo"
    sed -i 's/^@@ -1 +1 @@$/@@ -2 +2 @@/' "$repo/f.txt"
    run_subject "$repo" f.txt 1
    assert_rc 0 "parser: @@ content rc"
    assert_staged_has "$repo" "+@@ -2 +2 @@" "parser: @@ content staged"

    local repo2
    repo2=$(new_repo)
    printf 'old mode 100644\nb\n' > "$repo2/f.txt"
    commit_all "$repo2"
    sed -i 's/^old mode 100644$/old mode 100600/' "$repo2/f.txt"
    run_subject "$repo2" f.txt 1
    assert_rc 0 "parser: old mode content rc"
    assert_staged_has "$repo2" "+old mode 100600" "parser: old mode content staged"

    local repo3
    repo3=$(new_repo)
    printf 'deleted file mode 100644\nb\n' > "$repo3/f.txt"
    commit_all "$repo3"
    sed -i 's/^deleted file mode 100644$/deleted file mode 100755/' "$repo3/f.txt"
    run_subject "$repo3" f.txt 1
    assert_rc 0 "parser: deleted file mode content rc"
    assert_staged_has "$repo3" "+deleted file mode 100755" "parser: deleted file mode content staged"

    local repo4
    repo4=$(new_repo)
    printf 'rename from foo\nb\n' > "$repo4/f.txt"
    commit_all "$repo4"
    sed -i 's/^rename from foo$/rename from bar/' "$repo4/f.txt"
    run_subject "$repo4" f.txt 1
    assert_rc 0 "parser: rename from content rc"
    assert_staged_has "$repo4" "+rename from bar" "parser: rename from content staged"

    local repo5
    repo5=$(new_repo)
    printf 'new mode 100644\nb\n' > "$repo5/f.txt"
    commit_all "$repo5"
    sed -i 's/^new mode 100644$/new mode 100755/' "$repo5/f.txt"
    run_subject "$repo5" f.txt 1
    assert_rc 0 "parser: new mode content rc"
    assert_staged_has "$repo5" "+new mode 100755" "parser: new mode content staged"
}

test_content_types() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\nc' > "$repo/noeol.txt"
    commit_all "$repo"
    printf 'a\nB\nc' > "$repo/noeol.txt"
    run_subject "$repo" noeol.txt 1
    assert_rc 0 "content: no EOF newline rc"
    assert_staged_has "$repo" "+B" "content: no EOF newline staged"

    local repo2
    repo2=$(new_repo)
    printf 'a\r\nb\r\nc\r\n' > "$repo2/crlf.txt"
    commit_all "$repo2"
    printf 'a\r\nB\r\nc\r\n' > "$repo2/crlf.txt"
    run_subject "$repo2" crlf.txt 1
    assert_rc 0 "content: CRLF rc"
    assert_staged_has "$repo2" "+B" "content: CRLF staged"

    local repo3
    repo3=$(new_repo)
    printf 'a\n   \nc\n' > "$repo3/ws.txt"
    commit_all "$repo3"
    printf 'a\n\nc\n' > "$repo3/ws.txt"
    run_subject "$repo3" ws.txt 1
    assert_rc 0 "content: whitespace-only rc"

    local repo4
    repo4=$(new_repo)
    printf '\xEF\xBB\xBFa\nb\n' > "$repo4/bom.txt"
    commit_all "$repo4"
    sed -i 's/^b$/B/' "$repo4/bom.txt"
    run_subject "$repo4" bom.txt 1
    assert_rc 0 "content: BOM rc"
    assert_staged_has "$repo4" "+B" "content: BOM staged"

    local repo5
    repo5=$(new_repo)
    awk 'BEGIN { for (i = 0; i < 100000; i++) printf "a"; print "" }' > "$repo5/long.txt"
    commit_all "$repo5"
    awk 'BEGIN { for (i = 0; i < 100000; i++) printf "a"; print "b" }' > "$repo5/long.txt"
    run_subject "$repo5" long.txt 1
    assert_rc 0 "content: long line rc"
    if [[ "$(git -C "$repo5" show :long.txt | tail -c 2)" == "b" ]]; then
        pass "content: long line staged"
    else
        fail "content: long line staged" "index content does not end with b"
    fi

    local repo6
    repo6=$(new_repo)
    printf 'a\nb' > "$repo6/new.txt"
    run_subject "$repo6" new.txt 1
    assert_rc 0 "content: new file no EOF rc"
    if [[ "$(git -C "$repo6" show :new.txt)" == $'a\nb' ]]; then
        pass "content: new file no EOF staged"
    else
        fail "content: new file no EOF staged" "index content changed unexpectedly"
    fi
}

test_many_hunks() {
    local repo
    repo=$(new_repo)
    seq 1 300 | sed 's/^/line /' > "$repo/f.txt"
    commit_all "$repo"
    local i
    for i in $(seq 2 3 300); do
        sed -i "s/^line $i$/line $i changed/" "$repo/f.txt"
    done

    run_subject "$repo" --list f.txt
    assert_rc 0 "many hunks: list rc"
    assert_out_has "hunks: 100" "many hunks: count"

    run_subject "$repo" f.txt 1 50 100
    assert_rc 0 "many hunks: select rc"
    assert_staged_has "$repo" "+line 2 changed" "many hunks: first staged"
    assert_staged_has "$repo" "+line 149 changed" "many hunks: middle staged"
    assert_staged_has "$repo" "+line 299 changed" "many hunks: last staged"
    assert_staged_lacks "$repo" "+line 5 changed" "many hunks: unselected not staged"
}

test_secrets() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\nc\n' > "$repo/f.txt"
    commit_all "$repo"
    printf 'a\nAPI_KEY=abc123\nc\n' > "$repo/f.txt"

    run_subject "$repo" -n f.txt 1
    assert_rc 0 "secret added: dry-run rc"
    assert_err_has "possible secret" "secret added: warning"
    assert_err_lacks "abc123" "secret added: value withheld from warning"
    assert_out_lacks "API_KEY=abc123" "secret added: value withheld from diff"
    assert_out_has "[REDACTED]" "secret added: diff line redacted"

    run_subject "$repo" --list f.txt
    assert_err_lacks "possible secret" "secret added: list does not scan"
    assert_out_lacks "API_KEY=abc123" "secret added: list withholds value"
    assert_out_has "[REDACTED]" "secret added: list line redacted"

    printf 'a\npassword: changeme\nc\n' > "$repo/f.txt"
    run_subject "$repo" -n f.txt 1
    assert_rc 0 "secret placeholder: rc"
    assert_err_has "possible secret" "secret placeholder: warning"
    assert_err_lacks "changeme" "secret placeholder: value withheld"

    printf 'a\nPASSWORD: hunter2\nc\n' > "$repo/f.txt"
    run_subject "$repo" -n f.txt 1
    assert_err_has "possible secret" "secret uppercase: warning"
    assert_err_lacks "hunter2" "secret uppercase: value withheld"

    local repo2
    repo2=$(new_repo)
    printf 'a\nAPI_KEY=abc123\nc\n' > "$repo2/f.txt"
    commit_all "$repo2"
    printf 'a\nAPI_KEY=\nc\n' > "$repo2/f.txt"
    run_subject "$repo2" -n f.txt 1
    assert_rc 0 "secret removed: rc"
    assert_err_has "possible secret" "secret removed: warning"

    local repo3
    repo3=$(new_repo)
    printf 'a\nb\nc\n' > "$repo3/f.txt"
    commit_all "$repo3"
    printf 'a\nB\nc\n' > "$repo3/f.txt"
    run_subject "$repo3" -n f.txt 1
    assert_err_lacks "possible secret" "secret absent: no warning"
}

# ------------------------------------------------------------------ config

test_diff_config() {
    local repo
    repo=$(new_repo)
    seq 1 30 | sed 's/^/line /' > "$repo/f.txt"
    commit_all "$repo"
    sed -i 's/^line 2$/line 2 fixed/' "$repo/f.txt"
    sed -i 's/^line 25$/line 25 feature/' "$repo/f.txt"

    git -C "$repo" config diff.noprefix true
    git -C "$repo" config diff.mnemonicPrefix true
    git -C "$repo" config diff.context 7
    git -C "$repo" config diff.interhunkcontext 100
    git -C "$repo" config color.ui always

    run_subject "$repo" --list f.txt
    assert_rc 0 "config: list rc"
    assert_out_has "hunks: 2" "config: interhunkcontext overridden"
    assert_out_has "@@ -2 +2 @@" "config: context overridden"

    run_subject "$repo" f.txt 1
    assert_rc 0 "config: stage rc"
    assert_staged_has "$repo" "+line 2 fixed" "config: hunk staged"
    assert_staged_lacks "$repo" "+line 25 feature" "config: other hunk not staged"

    local repo2
    repo2=$(new_repo)
    printf 'a\nb\n' > "$repo2/f.txt"
    commit_all "$repo2"
    sed -i 's/^b$/B/' "$repo2/f.txt"
    git -C "$repo2" config diff.external false
    run_subject "$repo2" f.txt 1
    assert_rc 0 "config: external diff bypassed"
    assert_staged_has "$repo2" "+B" "config: external diff staged"

    local repo3
    repo3=$(new_repo)
    printf 'a\nb\n' > "$repo3/f.txt"
    commit_all "$repo3"
    sed -i 's/^b$/B/' "$repo3/f.txt"
    printf '*.txt diff=broken\n' > "$repo3/.gitattributes"
    git -C "$repo3" config diff.broken.command false
    run_subject "$repo3" f.txt 1
    assert_rc 0 "config: custom diff driver bypassed"
    assert_staged_has "$repo3" "+B" "config: custom driver staged"

    local repo4
    repo4=$(new_repo)
    printf 'a\nb\n' > "$repo4/f.txt"
    printf '*.txt diff=broken\n' > "$repo4/.gitattributes"
    commit_all "$repo4"
    sed -i 's/^b$/B/' "$repo4/f.txt"
    git -C "$repo4" config diff.broken.textconv "sed s/^/X/"
    run_subject "$repo4" f.txt 1
    assert_rc 0 "config: textconv bypassed"
    assert_staged_has "$repo4" "+B" "config: textconv staged"

    local repo5
    repo5=$(new_repo)
    git -C "$repo5" config core.autocrlf true
    printf 'a\r\nb\r\nc\r\n' > "$repo5/f.txt"
    commit_all "$repo5"
    printf 'a\r\nB\r\nc\r\n' > "$repo5/f.txt"
    run_subject "$repo5" f.txt 1
    assert_rc 0 "config: autocrlf rc"
    assert_staged_has "$repo5" "+B" "config: autocrlf staged"

    local repo6
    repo6=$(new_repo)
    git -C "$repo6" config core.quotePath false
    printf 'a\nb\n' > "$repo6/héllo.txt"
    commit_all "$repo6"
    sed -i 's/^b$/B/' "$repo6/héllo.txt"
    run_subject "$repo6" "héllo.txt" 1
    assert_rc 0 "config: quotePath false rc"
    assert_staged_has "$repo6" "+B" "config: quotePath false staged"
}

# ------------------------------------------------------------------ repo state

test_repo_state() {
    local outside="$TMP_ROOT/not-a-repo"
    mkdir -p "$outside"
    printf 'a\n' > "$outside/f.txt"
    set +e
    ( cd "$outside" && "$SUBJECT" --list f.txt ) >"$TMP_ROOT/out" 2>"$TMP_ROOT/err"
    CUR_RC=$?
    set -e
    CUR_OUT=$(<"$TMP_ROOT/out")
    CUR_ERR=$(<"$TMP_ROOT/err")
    assert_rc 1 "not a repo: rc"
    assert_err_has "not a git repository" "not a repo: message"

    local bare="$TMP_ROOT/bare.git"
    git init -q --bare "$bare"
    set +e
    ( cd "$bare" && "$SUBJECT" --list f.txt ) >"$TMP_ROOT/out" 2>"$TMP_ROOT/err"
    CUR_RC=$?
    set -e
    CUR_OUT=$(<"$TMP_ROOT/out")
    CUR_ERR=$(<"$TMP_ROOT/err")
    assert_rc 1 "bare repo: rc"

    local repo
    repo=$(new_repo)
    printf 'base\n' > "$repo/f.txt"
    commit_all "$repo"
    local base_branch
    base_branch=$(git -C "$repo" branch --show-current)
    git -C "$repo" checkout -q -b other
    printf 'other\n' > "$repo/f.txt"
    commit_all "$repo" other
    git -C "$repo" checkout -q "$base_branch"
    printf 'main\n' > "$repo/f.txt"
    commit_all "$repo" main
    set +e
    git -C "$repo" merge other >/dev/null 2>&1
    set -e

    run_subject "$repo" --list f.txt
    assert_rc 1 "conflict: rc"
    assert_err_has "unresolved conflicts" "conflict: message"
    if [[ -n "$(git -C "$repo" ls-files -u -- f.txt)" ]]; then
        pass "conflict: unmerged entry remains"
    else
        fail "conflict: unmerged entry remains" "unmerged entry disappeared"
    fi

    local repo2
    repo2=$(new_repo)
    printf 'a\nb\n' > "$repo2/f.txt"
    commit_all "$repo2"
    sed -i 's/^b$/B/' "$repo2/f.txt"
    git -C "$repo2" checkout -q --detach HEAD
    run_subject "$repo2" f.txt 1
    assert_rc 0 "detached HEAD: stage rc"
    assert_staged_has "$repo2" "+B" "detached HEAD: staged"

    local repo3
    repo3=$(new_repo)
    printf 'a\nb\n' > "$repo3/f.txt"
    commit_all "$repo3"
    sed -i 's/^b$/B/' "$repo3/f.txt"
    : > "$repo3/.git/index.lock"
    run_subject "$repo3" f.txt 1
    assert_rc 1 "index lock: rc"
    assert_staged_empty "$repo3" "index lock: index unchanged"
    rm -f "$repo3/.git/index.lock"

    local repo4
    repo4=$(new_repo)
    printf 'a\nb\n' > "$repo4/f.txt"
    commit_all "$repo4"
    sed -i 's/^b$/B/' "$repo4/f.txt"
    chmod 444 "$repo4/f.txt"
    run_subject "$repo4" f.txt 1
    assert_rc 0 "read-only worktree: stage rc"
    chmod 644 "$repo4/f.txt"
}

# ------------------------------------------------------------------ CLI

test_whole_mode() {
    local repo
    repo=$(new_repo)
    seq 1 10 | sed 's/^/line /' > "$repo/f.txt"
    printf 'a\nb\n' > "$repo/g.txt"
    commit_all "$repo"
    sed -i 's/^line 2$/line 2 fixed/; s/^line 9$/line 9 feature/' "$repo/f.txt"
    sed -i 's/^b$/B/' "$repo/g.txt"

    run_subject "$repo" f.txt
    assert_rc 0 "whole: bare path rc"
    assert_staged_has "$repo" "+line 2 fixed" "whole: first change staged"
    assert_staged_has "$repo" "+line 9 feature" "whole: second change staged"
    assert_unstaged_has "$repo" "+B" "whole: other path remains"

    git -C "$repo" reset -q
    run_subject "$repo" f.txt g.txt
    assert_rc 0 "whole: multi-path rc"
    assert_staged_has "$repo" "+line 2 fixed" "whole: multi first staged"
    assert_staged_has "$repo" "+B" "whole: multi second staged"
    assert_unstaged_empty "$repo" "whole: multi nothing unstaged"

    local repo2
    repo2=$(new_repo)
    printf 'x\ny\n' > "$repo2/a b.txt"
    commit_all "$repo2"
    sed -i 's/^y$/Y/' "$repo2/a b.txt"
    run_subject "$repo2" "a b.txt"
    assert_rc 0 "whole: space path rc"
    assert_staged_has "$repo2" "+Y" "whole: space path staged"

    local repo3
    repo3=$(new_repo)
    printf 'a\n' > "$repo3/f.txt"
    commit_all "$repo3"
    run_subject "$repo3" f.txt
    assert_rc 0 "whole: no changes rc"
    assert_out_has "nothing to stage" "whole: no changes message"
    assert_staged_empty "$repo3" "whole: no changes index empty"

    local repo4
    repo4=$(new_repo)
    printf 'a\nb\n' > "$repo4/f.txt"
    commit_all "$repo4"
    sed -i 's/^b$/B/' "$repo4/f.txt"
    run_subject "$repo4" f.txt nope.txt
    assert_rc 1 "whole: invalid multi rc"
    assert_err_has "does not exist" "whole: invalid multi message"
    assert_staged_empty "$repo4" "whole: valid path not staged after invalid"
}

test_whole_file_types() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\n' > "$repo/del.txt"
    printf 'old\n' > "$repo/old.txt"
    printf 'a\nb\n' > "$repo/mode.sh"
    printf '\0\1\2' > "$repo/bin.dat"
    commit_all "$repo"

    rm "$repo/del.txt"
    mv "$repo/old.txt" "$repo/moved.txt"
    chmod +x "$repo/mode.sh"
    printf '\0\1\3' > "$repo/bin.dat"
    printf 'new\ncontent\n' > "$repo/newfile.txt"

    run_subject "$repo" del.txt
    assert_rc 0 "whole types: deletion rc"
    assert_status_has "$repo" "D  del.txt" "whole types: deletion staged"

    run_subject "$repo" old.txt moved.txt
    assert_rc 0 "whole types: rename rc"
    assert_staged_has "$repo" "rename from old.txt" "whole types: rename old"
    assert_staged_has "$repo" "rename to moved.txt" "whole types: rename new"

    run_subject "$repo" mode.sh
    assert_rc 0 "whole types: mode rc"
    assert_mode "$repo" mode.sh 100755 "whole types: mode staged"

    run_subject "$repo" bin.dat
    assert_rc 0 "whole types: binary rc"
    assert_err_has "binary file" "whole types: binary warning"
    assert_status_has "$repo" "M  bin.dat" "whole types: binary staged"

    run_subject "$repo" newfile.txt
    assert_rc 0 "whole types: new file rc"
    assert_status_has "$repo" "A  newfile.txt" "whole types: new file staged"
}

test_whole_dry_run() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\n' > "$repo/f.txt"
    commit_all "$repo"
    sed -i 's/^b$/B/' "$repo/f.txt"

    run_subject "$repo" -n f.txt
    assert_rc 0 "whole dry-run: rc"
    assert_out_has "path: f.txt" "whole dry-run: path header"
    assert_out_has "+B" "whole dry-run: diff"
    assert_staged_empty "$repo" "whole dry-run: index unchanged"
}

test_whole_secret() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\n' > "$repo/f.txt"
    commit_all "$repo"
    printf 'a\nAPI_KEY=abc123\n' > "$repo/f.txt"

    run_subject "$repo" f.txt
    assert_rc 0 "whole secret: rc"
    assert_err_has "possible secret" "whole secret: warning"
    assert_staged_has "$repo" "+API_KEY=abc123" "whole secret: staged"
}

test_secret_files() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\n' > "$repo/f.txt"
    commit_all "$repo"
    printf 'a\nB\n' > "$repo/f.txt"

    run_subject "$repo" --list f.txt
    assert_rc 0 "secret files: clean list rc"
    assert_out_has "secret file check: no findings" "secret files: clean list result"

    printf 'SECRET=abc\n' > "$repo/.env"
    run_subject "$repo" --list .env
    assert_rc 0 "secret files: .env list rc"
    assert_out_has "secret file check: 1 finding(s): .env" "secret files: .env finding"

    mkdir -p "$repo/deploy"
    printf 'example\n' > "$repo/.env.example"
    printf 'data\n' > "$repo/deploy/key.pem"
    printf 'ssh-rsa AAAA\n' > "$repo/id_rsa.pub"
    printf '{"token":"x"}\n' > "$repo/credentials.json"

    run_subject "$repo" .env deploy/key.pem credentials.json
    assert_rc 0 "secret files: whole rc"
    assert_out_has "secret file check: 3 finding(s): .env deploy/key.pem credentials.json" "secret files: whole findings"

    run_subject "$repo" .env.example id_rsa.pub
    assert_out_has "secret file check: no findings" "secret files: allowed names"

    mkdir -p "$repo/.aws" "$repo/.kube"
    printf 'x\n' > "$repo/id_ed25519"
    printf 'x\n' > "$repo/app.ppk"
    printf 'x\n' > "$repo/app.p12"
    printf 'x\n' > "$repo/gcp-service-account.json"
    printf 'x\n' > "$repo/gcp_service_account.json"
    printf 'x\n' > "$repo/terraform.tfstate"
    printf 'x\n' > "$repo/.npmrc"
    printf 'x\n' > "$repo/.pypirc"
    printf 'x\n' > "$repo/.netrc"
    printf 'x\n' > "$repo/_netrc"
    printf 'x\n' > "$repo/.git-credentials"
    printf 'x\n' > "$repo/.htpasswd"
    printf 'x\n' > "$repo/.aws/credentials"
    printf 'x\n' > "$repo/.kube/config"

    run_subject "$repo" id_ed25519 app.ppk app.p12 gcp-service-account.json \
        gcp_service_account.json terraform.tfstate .npmrc .pypirc .netrc _netrc \
        .git-credentials .htpasswd .aws/credentials .kube/config
    assert_out_has "secret file check: 14 finding(s):" "secret files: broad set count"
    assert_out_has ".aws/credentials" "secret files: cloud path finding"
    assert_out_has "terraform.tfstate" "secret files: terraform finding"
    assert_out_has ".npmrc" "secret files: npmrc finding"

    printf 'example\n' > "$repo/.env.sample"
    printf 'example\n' > "$repo/.env.template"
    printf 'public\n' > "$repo/id_ed25519.pub"
    printf 'notes\n' > "$repo/service-account-notes.json"
    printf 'notes\n' > "$repo/README.md"
    run_subject "$repo" .env.sample .env.template id_ed25519.pub service-account-notes.json README.md
    assert_out_has "secret file check: no findings" "secret files: broad exclusions"
}

test_secret_content() {
    local repo gh_token
    repo=$(new_repo)
    printf 'clean\n' > "$repo/clean.txt"
    commit_all "$repo"

    run_subject "$repo" --list clean.txt
    assert_out_has "secret content check: no findings" "content: clean file"

    printf 'prefix AKIA1234567890ABCDEF suffix\n' > "$repo/aws.txt"
    gh_token='abcdefghijklmnopqrstuvwxyz0123456789'
    printf 'token ghp_%s\n' "$gh_token" > "$repo/gh.txt"
    printf -- '-----BEGIN PRIVATE KEY-----\ndata\n' > "$repo/key.txt"

    run_subject "$repo" --list aws.txt
    assert_out_has "secret content check: 1 finding(s): aws.txt:1 (AWS access key)" "content: AWS finding"

    run_subject "$repo" aws.txt
    assert_out_lacks "AKIA1234567890ABCDEF" "content: AWS value not printed"

    run_subject "$repo" --list gh.txt
    assert_out_has "GitHub token" "content: GitHub finding"

    run_subject "$repo" gh.txt
    assert_out_lacks "$gh_token" "content: GitHub value not printed"

    run_subject "$repo" --list key.txt
    assert_out_has "private key" "content: private key finding"

    run_subject "$repo" aws.txt gh.txt key.txt
    assert_out_has "secret content check: 3 finding(s):" "content: multiple findings"

    printf 'sk-ant-api03-%s\n' 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789' > "$repo/anthropic.txt"
    printf 'glpat-%s\n' 'ZyXwVuTsRqPoNmLkJiHgFeDcBa' > "$repo/gitlab.txt"
    printf 'npm_%s\n' 'QwErTyUiOpAsDfGhJkLzXcVbNm1234567890' > "$repo/npm.txt"
    printf 'https://hooks.slack.com/services/T12345678/B12345678/%s\n' 'AbCdEfGhIjKlMnOpQrSt' > "$repo/webhook.txt"

    run_subject "$repo" anthropic.txt gitlab.txt npm.txt webhook.txt
    assert_out_has "secret content check: 4 finding(s):" "content: provider signatures"
    assert_out_has "Anthropic key" "content: Anthropic finding"
    assert_out_has "GitLab token" "content: GitLab finding"
    assert_out_has "npm token" "content: npm finding"
    assert_out_has "Slack webhook" "content: webhook finding"

    printf 'DATABASE_URL=postgresql://app_user:S3cur3L0ngPwd@db.example.com:5432/app\n' > "$repo/db.txt"
    # Build the DSN at runtime: a literal credential-shaped URI in this file
    # trips secret scanners even though it is only a fixture.
    printf 'mongodb+srv://admin:%s@cluster0.mongodb.net\n' 'fixture-password-not-real' > "$repo/atlas.txt"
    printf 'jdbc:postgresql://db:5432/app?user=app&password=SuperSecretValue123\n' > "$repo/jdbc.txt"
    printf 'postgres://user:password@localhost/db\n' > "$repo/dbdoc.txt"
    printf 'Example token: ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\n' > "$repo/fpo.txt"
    printf 'Fixture: ghp_testaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n' >> "$repo/fpo.txt"
    printf 'Fixture: gsk_testaaaaaaaaaaaaaaaaaaaa\n' >> "$repo/fpo.txt"
    printf 'Local DSN: postgres://user:password@localhost:5432/mydb\n' >> "$repo/fpo.txt"

    run_subject "$repo" db.txt atlas.txt jdbc.txt
    assert_out_has "secret content check: 3 finding(s):" "content: database credentials"
    assert_out_has "database credential URL" "content: DSN finding"
    assert_out_has "JDBC credential URL" "content: JDBC finding"

    run_subject "$repo" atlas.txt
    assert_out_lacks "fixture-password-not-real" "content: DSN value not printed"

    run_subject "$repo" --list dbdoc.txt
    assert_out_has "secret content check: no findings" "content: docs DSN ignored"

    printf 'DATABASE_URL=postgresql://app:P3ssw0rdL0ngValue@db.example.com:5432/app\n' > "$repo/dbexample.txt"
    printf 'snowflake://acct.example?password=VeryL0ngSnowflakePassword\n' > "$repo/sf.txt"
    run_subject "$repo" dbexample.txt sf.txt
    assert_out_has "secret content check: 2 finding(s):" "content: example host not skipped"
    assert_out_has "Snowflake connection" "content: Snowflake finding"

    run_subject "$repo" --list fpo.txt
    assert_out_has "secret content check: no findings" "content: placeholder values ignored"

    printf 'gsk_%s\n' 'AbCdEfGhIjKlMnOpQrSt' > "$repo/groq.txt"
    printf 'hf_%s\n' 'AbCdEfGhIjKlMnOpQrStUvWxYz0123' > "$repo/hf.txt"
    printf 'sntrys_%s\n' 'QwErTyUiOpAsDfGhJkLm' > "$repo/sentry.txt"
    printf 'whsec_%s\n' 'ZxCvBnMlKjHgFdSaQwEr' > "$repo/whsec.txt"
    printf 'DD_API_KEY=%s\n' 'abcdef0123456789abcdef0123456789' > "$repo/dd.txt"
    printf 'VERCEL_TOKEN=%s\n' 'AbCdEfGhIjKlMnOpQrStUvWx' > "$repo/vercel.txt"
    printf 'sq0atp-%s\n' 'ZyXwVuTsRqPoNmLkJiHgFeDc' > "$repo/square.txt"

    run_subject "$repo" groq.txt hf.txt sentry.txt whsec.txt dd.txt vercel.txt square.txt
    assert_out_has "secret content check: 7 finding(s):" "content: second tier signatures"
    assert_out_has "Groq key" "content: Groq finding"
    assert_out_has "Hugging Face token" "content: Hugging Face finding"
    assert_out_has "Sentry token" "content: Sentry finding"
    assert_out_has "Stripe webhook secret" "content: webhook secret finding"
    assert_out_has "Datadog key" "content: Datadog finding"
    assert_out_has "Vercel token" "content: Vercel finding"
    assert_out_has "Square token" "content: Square finding"

    printf 'password=changeme\napi_key: example\n' > "$repo/generic.txt"
    run_subject "$repo" --list generic.txt
    assert_out_has "secret content check: no findings" "content: generic assignments ignored"

    printf '\0\1-----BEGIN PRIVATE KEY-----\0' > "$repo/blob.bin"
    run_subject "$repo" blob.bin
    assert_out_has "secret content check: no findings" "content: binary skipped"
}

test_secret_redaction() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\nc\n' > "$repo/f.txt"
    commit_all "$repo"
    printf 'a\nAPI_KEY=supersecret123\nc\n' > "$repo/f.txt"
    printf 'ghp_abcdefghijklmnopqrstuvwxyz0123456789\n' > "$repo/token.txt"
    printf 'API_TOKEN=envvalue123456\n' > "$repo/.env"
    printf -- '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAsecretmaterial\n-----END RSA PRIVATE KEY-----\n' > "$repo/keys.txt"

    run_subject "$repo" --review
    assert_rc 0 "review: rc"
    assert_err_has "possible secret" "review: warns without values"
    assert_err_lacks "supersecret123" "review: warning withholds value"
    assert_out_lacks "supersecret123" "review: worktree diff withholds value"
    assert_out_lacks "ghp_abcdefghijklmnopqrstuvwxyz0123456789" "review: signature withheld"
    assert_out_lacks "MIIEowIBAAKCAQEAsecretmaterial" "review: key body withheld"
    assert_out_lacks "envvalue123456" "review: secret-named file withheld"
    assert_out_has "content withheld" "review: secret-named file noted"
    assert_out_has "[REDACTED]" "review: matched lines redacted"

    run_subject "$repo" -n -- keys.txt
    assert_rc 0 "secret-content dry-run: rc"
    assert_out_lacks "MIIEowIBAAKCAQEAsecretmaterial" "secret-content dry-run: key body withheld"
    assert_out_has "content withheld" "secret-content dry-run: noted"

    run_subject "$repo" -n -- .env
    assert_rc 0 "secret-named dry-run: rc"
    assert_out_lacks "envvalue123456" "secret-named dry-run: value withheld"
    assert_out_has "content withheld" "secret-named dry-run: noted"

    run_subject "$repo" --review --staged
    assert_rc 0 "review staged: rc"
    assert_out_has "no staged changes" "review staged: empty index"
    assert_out_lacks "supersecret123" "review staged: nothing leaked"

    git -C "$repo" add -- f.txt .env
    run_subject "$repo" --review --staged
    assert_rc 0 "review staged: with staged secret rc"
    assert_out_lacks "supersecret123" "review staged: value withheld"
    assert_out_has "[REDACTED]" "review staged: line redacted"
    assert_out_lacks "ghp_abcdefghijklmnopqrstuvwxyz0123456789" "review staged: only index shown"
    assert_out_lacks "envvalue123456" "review staged: secret-named value withheld"
    assert_out_has "withheld paths: .env" "review staged: withheld path listed"
    assert_staged_has "$repo" "+API_KEY=supersecret123" "review staged: index untouched"
}

test_review_unknown_formats() {
    local repo opaque_auth opaque_bearer opaque_pem
    repo=$(new_repo)
    printf 'visible context\n' > "$repo/app.conf"
    commit_all "$repo"

    opaque_auth='7f3a9c2e5b1d4f6082ad6e7c3b9f1428'
    opaque_bearer='A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6'
    opaque_pem='MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQ'
    printf 'visible context\nSERVICE_AUTH = %s\nAuthorization: Bearer %s\n%s\n' \
        "$opaque_auth" "$opaque_bearer" "$opaque_pem" > "$repo/app.conf"

    run_subject "$repo" --review
    assert_rc 0 "review unknown: rc"
    assert_out_lacks "$opaque_auth" "review unknown: assignment value absent"
    assert_out_lacks "$opaque_bearer" "review unknown: bearer value absent"
    assert_out_lacks "$opaque_pem" "review unknown: bare token absent"
    assert_out_has "[REDACTED]" "review unknown: suspicious lines redacted"
    assert_out_has "visible context" "review unknown: benign line kept"
    assert_err_has "possible secret" "review unknown: warns without values"
    assert_err_lacks "$opaque_auth" "review unknown: warning has no value"

    printf 'visible context\nSERVICE_AUTH = %s\n' "$opaque_auth" > "$repo/staged.conf"
    git -C "$repo" add -- staged.conf
    run_subject "$repo" --review --staged
    assert_rc 0 "review staged unknown: rc"
    assert_out_lacks "$opaque_auth" "review staged unknown: value absent"
    assert_out_has "[REDACTED]" "review staged unknown: line redacted"
    assert_out_has "visible context" "review staged unknown: benign line kept"
    assert_err_has "possible secret" "review staged unknown: warns without values"
    assert_err_lacks "$opaque_auth" "review staged unknown: warning has no value"
    assert_staged_has "$repo" "+SERVICE_AUTH = $opaque_auth" "review staged unknown: index untouched"
}

test_secret_ignore() {
    local repo
    repo=$(new_repo)
    printf 'x\n' > "$repo/f.txt"
    commit_all "$repo"
    printf 'AKIA1234567890ABCDEF\n' > "$repo/aws.txt"
    printf 'ghp_abcdefghijklmnopqrstuvwxyz0123456789\n' > "$repo/gh.txt"

    run_subject "$repo" --list aws.txt
    assert_out_has "secret content check: 1 finding(s): aws.txt:1 (AWS access key)" "ignore: finding before allowlist"

    cat > "$repo/.secret-ignore" <<'EOF'
# reviewed fixture

^aws\.txt:[0-9]+ \(AWS access key\)$
EOF
    run_subject "$repo" --list aws.txt
    assert_out_has "secret content check: no findings (1 ignored)" "ignore: allowlisted finding"

    run_subject "$repo" --list gh.txt
    assert_out_has "secret content check: 1 finding(s): gh.txt:1 (GitHub token)" "ignore: other finding kept"

    cat >> "$repo/.secret-ignore" <<'EOF'
^gh\.txt:[0-9]+ \(GitHub token\)$
EOF
    run_subject "$repo" aws.txt gh.txt
    assert_out_has "secret content check: no findings (2 ignored)" "ignore: multiple allowlisted"
}

test_paths_mode() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\n' > "$repo/1"
    printf 'a\nb\n' > "$repo/2"
    commit_all "$repo"
    sed -i 's/^b$/B/' "$repo/1" "$repo/2"

    run_subject "$repo" --paths 1 2
    assert_rc 0 "paths mode: rc"
    assert_staged_has "$repo" "+B" "paths mode: staged"
    assert_unstaged_empty "$repo" "paths mode: nothing unstaged"
}

test_hunks_mode() {
    local repo
    repo=$(new_repo)
    seq 1 20 | sed 's/^/line /' > "$repo/f.txt"
    commit_all "$repo"
    sed -i 's/^line 2$/line 2 fixed/; s/^line 19$/line 19 feature/' "$repo/f.txt"

    run_subject "$repo" --hunks f.txt 1
    assert_rc 0 "hunks mode: valid rc"
    assert_staged_has "$repo" "+line 2 fixed" "hunks mode: selected staged"
    assert_staged_lacks "$repo" "+line 19 feature" "hunks mode: other not staged"

    run_subject "$repo" --hunks f.txt x
    assert_rc 1 "hunks mode: invalid rc"
    assert_err_has "invalid hunk selector" "hunks mode: invalid message"
}

test_cli() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\nc\n' > "$repo/f.txt"
    commit_all "$repo"
    sed -i 's/^b$/B/' "$repo/f.txt"

    run_subject "$repo" --help
    assert_rc 0 "cli: help rc"
    assert_out_has "Usage:" "cli: help output"

    run_subject "$repo"
    assert_rc 1 "cli: no args rc"
    assert_err_has "missing path" "cli: no args message"

    run_subject "$repo" --nope f.txt
    assert_rc 1 "cli: unknown option rc"
    assert_err_has "unknown option" "cli: unknown option message"

    run_subject "$repo" --list f.txt 1
    assert_rc 1 "cli: list with hunks rc"
    assert_err_has "cannot combine" "cli: list with hunks message"

    run_subject "$repo" --all f.txt 1
    assert_rc 1 "cli: all with hunks rc"
    assert_err_has "cannot combine" "cli: all with hunks message"

    run_subject "$repo" --list --all f.txt
    assert_rc 0 "cli: list plus all rc"
    assert_out_has "hunks:" "cli: list plus all output"

    run_subject "$repo" --dry-run f.txt 1
    assert_rc 0 "cli: dry-run rc"
    assert_out_has "diff --git" "cli: dry-run patch"
    assert_staged_empty "$repo" "cli: dry-run does not stage"

    run_subject "$repo" --dry-run f.txt 99
    assert_rc 1 "cli: dry-run invalid hunk rc"

    run_subject "$repo" -n --all f.txt
    assert_rc 0 "cli: dry-run all rc"
    assert_staged_empty "$repo" "cli: dry-run all does not stage"

    run_subject "$repo" --list
    assert_rc 1 "cli: list missing file rc"

    run_subject "$repo" --staged
    assert_rc 1 "cli: staged without review rc"
    assert_err_has "requires --review" "cli: staged without review message"

    run_subject "$repo" --review f.txt
    assert_rc 1 "cli: review with path rc"
    assert_err_has "takes no paths" "cli: review with path message"

    run_subject "$repo" --review --dry-run
    assert_rc 1 "cli: review with dry-run rc"
    assert_err_has "cannot combine" "cli: review with dry-run message"

    run_subject "$repo" --review
    assert_rc 0 "cli: review rc"
    assert_staged_empty "$repo" "cli: review leaves index unchanged"

    local clean="$TMP_ROOT/clean"
    mkdir -p "$clean"
    set +e
    ( cd "$repo" && TMPDIR="$clean" "$SUBJECT" f.txt 99 ) >/dev/null 2>&1
    CUR_RC=$?
    set -e
    assert_rc 1 "cleanup: failure rc"
    if [[ -z "$(ls -A "$clean")" ]]; then
        pass "cleanup: temp directory empty after failure"
    else
        fail "cleanup: temp directory empty after failure" "leftovers: $(ls -A "$clean")"
    fi
}

# ------------------------------------------------------------------ lines

test_lines_listing() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\nc\n' > "$repo/f.txt"
    commit_all "$repo"
    printf 'a\nB\nc\n' > "$repo/f.txt"

    run_subject "$repo" --list --lines f.txt
    assert_rc 0 "lines list: rc"
    assert_out_has "file: f.txt" "lines list: path"
    assert_out_has "lines: 7" "lines list: count"
    assert_out_has "  1  diff --git a/f.txt b/f.txt" "lines list: numbered preamble"
    assert_out_has "  5  @@" "lines list: numbered hunk header"
    assert_out_has "  6  -b" "lines list: numbered removal"
    assert_out_has "  7  +B" "lines list: numbered addition"
}

test_lines_stage() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\nc\nd\n' > "$repo/f.txt"
    commit_all "$repo"
    printf 'a\nB\nc\nD\n' > "$repo/f.txt"

    run_subject "$repo" --lines f.txt 7
    assert_rc 0 "lines stage: addition rc"
    assert_staged_has "$repo" "+B" "lines stage: addition staged"
    assert_staged_lacks "$repo" "-b" "lines stage: paired removal not staged"
    assert_staged_lacks "$repo" "+D" "lines stage: other hunk not staged"
    assert_unstaged_has "$repo" "+D" "lines stage: other hunk still unstaged"

    git -C "$repo" reset -q
    run_subject "$repo" --lines f.txt 9
    assert_rc 0 "lines stage: removal rc"
    assert_staged_has "$repo" "-d" "lines stage: removal staged"
    assert_staged_lacks "$repo" "+D" "lines stage: paired addition not staged"
    assert_out_has "staged 1 line range(s) from f.txt" "lines stage: report"
}

test_lines_secret_gate() {
    local repo value aws
    repo=$(new_repo)
    value='fixtureOnlyValue123'
    aws='AKIA1234567890ABCDEF'
    printf 'a\nb\nc\n' > "$repo/f.txt"
    commit_all "$repo"
    printf 'a\nAPI_KEY=%s\nc\n' "$value" > "$repo/f.txt"

    run_subject "$repo" --lines f.txt 7
    assert_rc 1 "lines secret: heuristic gate rc"
    assert_err_has "no part staged" "lines secret: heuristic warning"
    assert_err_lacks "$value" "lines secret: heuristic value withheld"
    assert_out_lacks "$value" "lines secret: heuristic value not printed"
    assert_staged_empty "$repo" "lines secret: heuristic leaves index empty"

    printf 'prefix %s suffix\n' "$aws" > "$repo/aws.txt"
    run_subject "$repo" --lines aws.txt 7
    assert_rc 1 "lines secret: signature gate rc"
    assert_err_has "no part staged" "lines secret: signature warning"
    assert_err_lacks "$aws" "lines secret: signature value withheld"
    assert_staged_empty "$repo" "lines secret: signature leaves index empty"

    printf 'plain line\n' > "$repo/.env"
    run_subject "$repo" --list --lines .env
    assert_out_has "lines: withheld" "lines secret: named file withheld from listing"
    assert_out_lacks "plain line" "lines secret: named file content withheld"

    run_subject "$repo" --lines .env 7
    assert_rc 1 "lines secret: named file gate rc"
    assert_err_has "no part staged" "lines secret: named file warning"
    assert_staged_empty "$repo" "lines secret: named file leaves index empty"
}

test_lines_cli() {
    local repo clean
    repo=$(new_repo)
    printf 'a\nb\nc\n' > "$repo/f.txt"
    commit_all "$repo"
    printf 'a\nB\nc\n' > "$repo/f.txt"

    run_subject "$repo" --dry-run --lines f.txt 7
    assert_rc 0 "lines cli: dry-run rc"
    assert_out_has "diff --git" "lines cli: dry-run patch"
    assert_staged_empty "$repo" "lines cli: dry-run leaves index empty"

    run_subject "$repo" --lines f.txt
    assert_rc 1 "lines cli: missing selectors rc"
    assert_err_has "no line ranges selected" "lines cli: missing selectors message"

    run_subject "$repo" --lines f.txt x
    assert_rc 1 "lines cli: invalid selector rc"
    assert_err_has "invalid line selector" "lines cli: invalid selector message"

    run_subject "$repo" --lines f.txt 0
    assert_rc 1 "lines cli: zero selector rc"
    assert_err_has "out of range" "lines cli: zero selector message"

    run_subject "$repo" --lines f.txt 99
    assert_rc 1 "lines cli: large selector rc"
    assert_err_has "out of range" "lines cli: large selector message"

    run_subject "$repo" --lines f.txt 3-2
    assert_rc 1 "lines cli: reversed range rc"
    assert_err_has "out of range" "lines cli: reversed range message"

    run_subject "$repo" --lines f.txt 1
    assert_rc 1 "lines cli: preamble selector rc"
    assert_staged_empty "$repo" "lines cli: preamble selector stages nothing"

    run_subject "$repo" --lines f.txt 5
    assert_rc 1 "lines cli: header-only selector rc"
    assert_err_has "no changed lines" "lines cli: header-only selector message"

    run_subject "$repo" -c 2 --lines f.txt 7
    assert_rc 1 "lines cli: context rc"
    assert_err_has "cannot combine --lines with --context" "lines cli: context message"

    run_subject "$repo" --lines f.txt 7 --hunks
    assert_rc 1 "lines cli: hunks mode rc"
    assert_err_has "cannot combine" "lines cli: hunks mode message"

    run_subject "$repo" --list --lines --all f.txt
    assert_rc 1 "lines cli: list with all rc"
    assert_err_has "cannot combine" "lines cli: list with all message"

    run_subject "$repo" --lines f.txt 7 --all
    assert_rc 1 "lines cli: all mode rc"
    assert_err_has "cannot combine" "lines cli: all mode message"

    run_subject "$repo" --lines f.txt 7 --paths
    assert_rc 1 "lines cli: paths mode rc"
    assert_err_has "cannot combine" "lines cli: paths mode message"

    run_subject "$repo" --review --lines
    assert_rc 1 "lines cli: review rc"
    assert_err_has "cannot combine" "lines cli: review message"

    run_subject "$repo" --lines f.txt 7
    assert_rc 0 "lines cli: valid rc"
    if grep -q '^B$' "$repo/f.txt"; then
        pass "lines cli: worktree untouched"
    else
        fail "lines cli: worktree untouched" "worktree changed"
    fi

    clean="$TMP_ROOT/lines-clean"
    mkdir -p "$clean"
    set +e
    ( cd "$repo" && TMPDIR="$clean" "$SUBJECT" --lines f.txt 99 ) >/dev/null 2>&1
    CUR_RC=$?
    set -e
    assert_rc 1 "lines cli: cleanup failure rc"
    if [[ -z "$(ls -A "$clean")" ]]; then
        pass "lines cli: cleanup leaves temp dir empty"
    else
        fail "lines cli: cleanup leaves temp dir empty" "leftovers: $(ls -A "$clean")"
    fi
}

test_lines_untracked() {
    local repo
    repo=$(new_repo)
    printf 'a\nb\nc\nd\n' > "$repo/f.txt"
    commit_all "$repo"
    printf 'feature line\ntest line\n' > "$repo/new.txt"

    run_subject "$repo" --list --lines new.txt
    assert_rc 0 "lines untracked: list rc"
    assert_out_has "lines: 8" "lines untracked: line count"

    run_subject "$repo" --lines new.txt 7
    assert_rc 0 "lines untracked: first reason rc"
    assert_staged_has "$repo" "+feature line" "lines untracked: first reason staged"
    assert_staged_lacks "$repo" "+test line" "lines untracked: second reason not staged"
    assert_unstaged_has "$repo" "+test line" "lines untracked: second reason left unstaged"

    run_subject "$repo" --list --lines new.txt
    assert_rc 0 "lines untracked: re-list rc"
    assert_out_has "  6  +test line" "lines untracked: numbers reflect current diff"

    run_subject "$repo" --lines new.txt 6
    assert_rc 0 "lines untracked: second reason rc"
    assert_staged_has "$repo" "+test line" "lines untracked: second reason staged"
    assert_unstaged_empty "$repo" "lines untracked: nothing left unstaged"

    printf 'a\nB\nc\nD\n' > "$repo/f.txt"
    git -C "$repo" reset -q
    run_subject "$repo" --lines f.txt 7 10
    assert_rc 0 "lines ranges: multiple rc"
    assert_staged_has "$repo" "+B" "lines ranges: first range staged"
    assert_staged_has "$repo" "+D" "lines ranges: second range staged"
    assert_out_has "staged 2 line range(s) from f.txt" "lines ranges: report"
}

test_lines_redaction() {
    local repo value gh_token
    repo=$(new_repo)
    value='fixtureOnlyValue123'
    gh_token='abcdefghijklmnopqrstuvwxyz0123456789'
    printf 'a\nb\nc\n' > "$repo/f.txt"
    commit_all "$repo"
    printf 'a\nAPI_KEY=%s\nc\n' "$value" > "$repo/f.txt"
    printf 'ghp_%s\n' "$gh_token" > "$repo/token.txt"

    run_subject "$repo" --list --lines f.txt
    assert_rc 0 "lines redaction: list rc"
    assert_out_has "  7  +[REDACTED]" "lines redaction: numbered redacted line"
    assert_out_lacks "$value" "lines redaction: value withheld"

    run_subject "$repo" --list --lines token.txt
    assert_rc 0 "lines redaction: signed file list rc"
    assert_out_has "lines: withheld (secret-bearing path)" "lines redaction: signed file withheld"
    assert_out_lacks "$gh_token" "lines redaction: signed value withheld"
}

test_lines_file_types() {
    local repo
    repo=$(new_repo)
    printf 'target\n' > "$repo/target"
    ln -s target "$repo/link"
    commit_all "$repo"
    ln -sfn target2 "$repo/link"

    run_subject "$repo" --list --lines link
    assert_rc 1 "lines types: symlink list rc"
    assert_err_has "stage it whole" "lines types: symlink list message"

    run_subject "$repo" --lines link 6
    assert_rc 1 "lines types: symlink stage rc"
    assert_err_has "stage it whole" "lines types: symlink stage message"
    assert_staged_empty "$repo" "lines types: symlink leaves index empty"

    printf '\0\1binary\0' > "$repo/blob.bin"
    run_subject "$repo" --lines blob.bin 6
    assert_rc 1 "lines types: binary rc"
    assert_err_has "binary file" "lines types: binary warning"
    assert_staged_empty "$repo" "lines types: binary leaves index empty"
}

# ------------------------------------------------------------------ run

test_core_tracked
test_core_close_changes
test_core_selectors
test_core_invalid_selectors
test_context
test_untracked
test_index_state
test_unborn_branch
test_modes
test_binary
test_special_files
test_symlinks
test_whole_symlink_edges
test_deletion_and_rename
test_known_limitation_unstaged_rename
test_paths
test_paths_environment
test_nested_repo
test_parser_content_lines
test_content_types
test_many_hunks
test_secrets
test_diff_config
test_repo_state
test_whole_mode
test_whole_file_types
test_whole_dry_run
test_whole_secret
test_secret_files
test_secret_content
test_secret_ignore
test_secret_redaction
test_review_unknown_formats
test_paths_mode
test_hunks_mode
test_cli
test_lines_listing
test_lines_stage
test_lines_secret_gate
test_lines_cli
test_lines_untracked
test_lines_redaction
test_lines_file_types

printf '\n%d tests, %d failures\n' "$TESTS" "$FAILS"
if (( FAILS > 0 )); then
    exit 1
fi
