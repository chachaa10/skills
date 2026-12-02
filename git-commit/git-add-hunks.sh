#!/usr/bin/env bash
#
# git-add-hunks.sh - the safe, agent-first git add.
#
# Stages whole paths (content, mode, deletion, rename, binary, symlink) or
# selected hunks of one file. Updates the index only; never writes the worktree.
# Every run reports secret-named files and high-confidence content signatures
# among the paths in scope; matched values are never printed.
#
# Requires: bash 4+, git.
#
set -Eeuo pipefail

readonly PROG="${0##*/}"
readonly SECRET_RE='BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}|(token|secret|password|api[_-]?key)[[:space:]]*[=:]'
readonly CONTENT_MAX_BYTES=1048576
readonly CONTENT_SIGNATURES=(
    'private key|-----BEGIN (RSA |DSA |EC |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----'
    'AWS access key|AKIA[0-9A-Z]{16}'
    'AWS temporary key|ASIA[0-9A-Z]{16}'
    'GitHub token|gh[pousr]_[A-Za-z0-9]{36,}'
    'GitHub fine-grained token|github_pat_[A-Za-z0-9_]{20,}'
    'Slack token|xox[baprs]-[A-Za-z0-9-]{10,}'
    'Stripe live key|(sk|rk)_live_[A-Za-z0-9]{16,}'
    'Google API key|AIza[0-9A-Za-z_-]{35}'
    'OpenAI key|sk-[A-Za-z0-9]{40,}'
    'OpenAI project key|sk-proj-[A-Za-z0-9_-]{20,}'
    'Anthropic key|sk-ant-[A-Za-z0-9_-]{20,}'
    'Google OAuth secret|GOCSPX-[A-Za-z0-9_-]{20,}'
    'GitLab token|glpat-[A-Za-z0-9_-]{20,}'
    'npm token|npm_[A-Za-z0-9]{36,}'
    'PyPI token|pypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{20,}'
    'Docker Hub token|dckr_pat_[A-Za-z0-9_-]{20,}'
    'DigitalOcean token|dop_v1_[a-f0-9]{40,}'
    'SendGrid key|SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}'
    'Shopify token|shpat_[a-fA-F0-9]{32}'
    'Telegram bot token|[0-9]{8,10}:[A-Za-z0-9_-]{35}'
    'Slack webhook|https://hooks\.slack\.com/services/T[A-Za-z0-9]{8,}/B[A-Za-z0-9]{8,}/[A-Za-z0-9]{16,}'
    'Discord webhook|https://(canary\.|ptb\.)?discord\.com/api/webhooks/[0-9]{15,}/[A-Za-z0-9_-]{50,}'
    'Azure storage key|DefaultEndpointsProtocol=https;AccountName=[A-Za-z0-9]+;AccountKey=[A-Za-z0-9+/=]{40,}'
    'PGP private key|-----BEGIN PGP PRIVATE KEY BLOCK-----'
    'JWT|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}'
    'database credential URL|(postgres|postgresql|mysql|mongodb|mongodb\+srv|redis|rediss|amqp|amqps|mssql|cockroachdb)://[^:/@[:space:]]+:[^/@[:space:]]{8,}@'
    'JDBC credential URL|jdbc:[a-z]+://[^[:space:]]*[?&](password|pwd)=[^&[:space:]]{12,}'
    'Snowflake connection|snowflake://[^[:space:]]+[?&](password|pwd)=[^&[:space:]]{12,}'
    'Firebase server key|AAAA[A-Za-z0-9_-]{7}:APA91[A-Za-z0-9_-]{100,}'
    'Cloudflare token|CLOUDFLARE[_-]?(API[_-]?)?TOKEN[[:space:]]*[=:][[:space:]]*[^[:space:]]*[A-Za-z0-9_-]{30,}'
    'Vercel token|VERCEL[_-]?TOKEN[[:space:]]*[=:][[:space:]]*[^[:space:]]*[A-Za-z0-9_-]{20,}'
    'Netlify token|NETLIFY[_-]?(AUTH[_-]?)?TOKEN[[:space:]]*[=:][[:space:]]*[^[:space:]]*[A-Za-z0-9_-]{30,}'
    'Datadog key|(DD|DATADOG)[_-]?(API|APP)[_-]?KEY[[:space:]]*[=:][[:space:]]*[^[:space:]]*[a-fA-F0-9]{32}'
    'Sentry token|sntrys_[A-Za-z0-9]{20,}'
    'Square token|(sq0atp|sq0csp)-[A-Za-z0-9_-]{22,}'
    'Plaid secret|PLAID[_-]?SECRET[[:space:]]*[=:][[:space:]]*[^[:space:]]*[a-z0-9]{20,}'
    'Hugging Face token|hf_[A-Za-z0-9]{30,}'
    'Mistral key|MISTRAL[_-]?API[_-]?KEY[[:space:]]*[=:][[:space:]]*[^[:space:]]*[A-Za-z0-9]{32,}'
    'Groq key|gsk_[A-Za-z0-9]{20,}'
    'Resend key|re_[A-Za-z0-9]{20,}'
    'Algolia key|(ALGOLIA|ALGOLIADATA)[_-]?(ADMIN[_-]?)?(SEARCH[_-]?)?API[_-]?KEY[[:space:]]*[=:][[:space:]]*[^[:space:]]*[a-fA-F0-9]{32}'
    'Stripe webhook secret|whsec_[A-Za-z0-9]{16,}'
    'Postmark token|POSTMARK[_-]?API[_-]?TOKEN[[:space:]]*[=:][[:space:]]*[^[:space:]]*[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
    'Mailgun key|key-[0-9a-zA-Z]{32}'
)

repo_root=""
file_rel=""
diff_file=""
patch_file=""
tmp_dir=""
hunk_count=0
file_tracked=true
apply_options=()
secret_ignore_loaded=false
declare -a secret_ignore_patterns=()

die() {
    printf '%s: error: %s\n' "$PROG" "$*" >&2
    exit 1
}

warn() {
    printf '%s: warning: %s\n' "$PROG" "$*" >&2
}

is_secret_file() {
    local rel=$1
    local base=${rel##*/}

    # Exact paths where the filename itself is the credential store.
    case "$rel" in
        .aws/credentials|.kube/config) return 0 ;;
    esac

    case "$base" in
        .env|.env.*)
            case "$base" in
                *.example|*.sample|*.template) return 1 ;;
            esac
            return 0
            ;;
        id_rsa.pub|id_dsa.pub|id_ecdsa.pub|id_ed25519.pub) return 1 ;;
        id_rsa|id_dsa|id_ecdsa|id_ed25519|id_rsa.*|id_dsa.*|id_ecdsa.*|id_ed25519.*) return 0 ;;
        *.pem|*.key|*.ppk|*.p12|*.pfx|*.jks|*.keystore) return 0 ;;
        credentials.json|service-account.json|service_account.json|*service-account.json|*service_account.json) return 0 ;;
        terraform.tfstate|terraform.tfstate.backup) return 0 ;;
        .npmrc|.pypirc|.netrc|_netrc|.git-credentials|.htpasswd|.htpasswds) return 0 ;;
    esac
    return 1
}

# Skip matched values that are obviously placeholders, not credentials.
content_value_is_placeholder() {
    local value=${1,,}

    case "$value" in
        *example*|*placeholder*|*dummy*|*fake*|*sample*|*test*|*your*|*changeme*|*xxxx*|*'${'*|*'{{'*|*'<'*) return 0 ;;
    esac
    printf '%s' "$value" | awk 'BEGIN { run = 1; prev = "" }
        {
            for (i = 1; i <= length($0); i++) {
                c = substr($0, i, 1)
                if (c == prev) {
                    run++
                    if (run >= 8) exit 0
                } else {
                    run = 1
                }
                prev = c
            }
        }
        END { exit 1 }' && return 0
    return 1
}

# Skip DSNs whose password is an obvious placeholder from docs or fixtures.
credential_is_placeholder() {
    local file=$1 line_no=$2
    local line pw

    line=$(sed -n "${line_no}p" "$file") || return 1
    pw=$(printf '%s\n' "$line" | sed -E 's#.*://[^:/@[:space:]]*:([^@[:space:]]*)@.*#\1#')
    if [[ "$pw" == "$line" ]]; then
        pw=$(printf '%s\n' "$line" | sed -E 's#.*[?&](password|pwd)=([^&[:space:]]+).*#\2#')
    fi
    [[ "$pw" != "$line" ]] || return 1
    (( ${#pw} >= 8 )) || return 0

    case "$pw" in
        *'<'*|*'>'*|*'$'*|*'{'*|*'}'*) return 0 ;;
    esac
    case "${pw,,}" in
        example|sample|placeholder|changeme|password|passwd|secret|test|testing|dummy|fake|root|admin|postgres|mysql|redis|abc123|hunter2|your*|xxx*) return 0 ;;
    esac
    return 1
}

# Whole-file scan: high-confidence signatures only, never the matched value.
# Binary files, symlinks, deleted paths, and files over the size cap are skipped.
scan_secret_content() {
    local rel=$1
    local abs="$repo_root/$rel"
    local size entry label regex line value

    [[ -f "$abs" && ! -L "$abs" ]] || return 0
    size=$(wc -c < "$abs") || return 0
    if (( size > CONTENT_MAX_BYTES )); then
        warn "secret content check skipped '$rel' (over 1 MiB)"
        return 0
    fi
    if ! grep -Iq . "$abs"; then
        warn "secret content check skipped '$rel' (binary or empty)"
        return 0
    fi

    for entry in "${CONTENT_SIGNATURES[@]}"; do
        label=${entry%%|*}
        regex=${entry#*|}
        line=$(grep -nE -m1 -- "$regex" "$abs" 2>/dev/null | cut -d: -f1) || true
        [[ -n "$line" ]] || continue
        value=$(sed -n "${line}p" "$abs" | grep -oE -m1 -- "$regex" 2>/dev/null | head -n 1) || true
        case "$label" in
            'database credential URL'|'JDBC credential URL'|'Snowflake connection')
                if credential_is_placeholder "$abs" "$line"; then
                    continue
                fi
                ;;
            *)
                if [[ -n "$value" ]] && content_value_is_placeholder "$value"; then
                    continue
                fi
                ;;
        esac
        printf '%s:%s (%s)\n' "$rel" "$line" "$label"
    done
    return 0
}

# User-supplied false-positive allowlist: repo-root .secret-ignore, one ERE
# per line, matched against 'path:line (label)'. Blank lines and # are ignored.
load_secret_ignores() {
    local file="$repo_root/.secret-ignore"
    local line

    [[ "$secret_ignore_loaded" == true ]] && return 0
    secret_ignore_loaded=true
    [[ -f "$file" ]] || return 0

    while IFS= read -r line || [[ -n "$line" ]]; do
        line=${line%$'\r'}
        [[ -z "$line" || "$line" == \#* ]] && continue
        secret_ignore_patterns+=("$line")
    done < "$file"
    return 0
}

is_secret_ignored() {
    local finding=$1 pattern

    for pattern in "${secret_ignore_patterns[@]}"; do
        [[ "$finding" =~ $pattern ]] && return 0
    done
    return 1
}

report_secret_files() {
    local -a findings=()
    local -a content=()
    local rel line
    local ignored=0

    load_secret_ignores

    for rel in "$@"; do
        if is_secret_file "$rel"; then
            findings+=("$rel")
        fi
        while IFS= read -r line; do
            if is_secret_ignored "$line"; then
                ignored=$((ignored + 1))
            else
                content+=("$line")
            fi
        done < <(scan_secret_content "$rel")
    done

    if (( ${#findings[@]} == 0 )); then
        printf 'secret file check: no findings\n'
    else
        printf 'secret file check: %d finding(s): %s\n' "${#findings[@]}" "${findings[*]}"
    fi

    if (( ${#content[@]} == 0 && ignored == 0 )); then
        printf 'secret content check: no findings\n'
    elif (( ignored == 0 )); then
        printf 'secret content check: %d finding(s): %s\n' "${#content[@]}" "${content[*]}"
    elif (( ${#content[@]} == 0 )); then
        printf 'secret content check: no findings (%d ignored)\n' "$ignored"
    else
        printf 'secret content check: %d finding(s), %d ignored: %s\n' "${#content[@]}" "$ignored" "${content[*]}"
    fi
}

usage() {
    cat <<EOF
Usage: $PROG [options] <path>...
       $PROG --list <file>
       $PROG --hunks <file> [hunk...]

Stage paths whole, like git add, or selected hunks of one file.

Without hunk selectors, each path is staged whole, including content,
mode, deletion, rename, binary, and symlink changes. With numeric
selectors after one file, only those hunks are staged; stage other whole
paths in a separate call. Mode changes stay unstaged. Symlinks are always
staged whole. Directories and submodule paths are refused; pass files or
use plain git add.

Options:
  -l, --list          List hunks of one file and exit.
  -a, --all           Stage every hunk of one file (content only).
  -H, --hunks         Force hunk mode: <file> [hunk...].
  -P, --paths         Force whole-path mode: <path>...
  -c, --context N     Context lines per hunk (default: 0).
  -n, --dry-run       Print what would be staged; change nothing.
  -h, --help          Show this help.

Examples:
  $PROG src/cart.js                 stage the whole file
  $PROG src/a.js src/b.js           stage both whole
  $PROG src/cart.js 1 3             stage hunks 1 and 3
  $PROG --list src/cart.js          show hunks
  $PROG --all src/cart.js           all hunks, content only
  $PROG old.js new.js               stage a move
EOF
}

cleanup() {
    if [[ -n "$tmp_dir" && -d "$tmp_dir" ]]; then
        rm -rf -- "$tmp_dir"
    fi
    return 0
}
trap cleanup EXIT

is_tracked() {
    git -C "$repo_root" ls-files --error-unmatch -- "$1" >/dev/null 2>&1
}

# Print the repository-relative path after validating it.
resolve_path() {
    local input=$1
    local dir base abs parent rel

    [[ -n "$input" ]] || die "empty file path"
    [[ "$input" != *$'\n'* ]] || die "filenames with newlines are not supported"

    dir=$(dirname -- "$input")
    base=$(basename -- "$input")

    if ! abs=$(CDPATH= cd -P -- "$dir" 2>/dev/null && pwd -P); then
        die "cannot resolve directory of '$input'"
    fi

    abs="${abs%/}/$base"

    if [[ "$abs" != "$repo_root"/* ]]; then
        die "'$input' is outside the repository ($repo_root)"
    fi

    rel=${abs#"$repo_root"/}

    case "/$rel/" in
        */.git/*) die "'$input' is inside a .git directory; refusing to stage it" ;;
    esac

    parent=$(dirname -- "$rel")
    while [[ "$parent" != "." ]]; do
        if [[ -e "$repo_root/$parent/.git" ]]; then
            die "'$input' is inside a nested repository; stage it there or add it as a submodule"
        fi
        parent=$(dirname -- "$parent")
    done

    if [[ -d "$abs" && ! -L "$abs" ]]; then
        die "'$input' is a directory; pass files"
    fi

    if [[ ! -e "$abs" && ! -L "$abs" ]] && ! is_tracked "$rel"; then
        die "'$input' does not exist and is not tracked"
    fi

    if [[ -e "$abs" && ! -f "$abs" && ! -L "$abs" ]]; then
        die "'$input' is not a regular file or symlink"
    fi

    if [[ -n $(git -C "$repo_root" ls-files -u -- "$rel") ]]; then
        die "'$input' has unresolved conflicts; resolve them first"
    fi

    if git -C "$repo_root" check-ignore -q -- "$rel"; then
        die "'$input' is ignored; stage it only if you mean to"
    fi

    printf '%s\n' "$rel"
}

# Write the diff for one path to OUT. Returns 0 even when the diff is empty;
# returns git's status when git itself fails.
path_diff_to_file() {
    local rel=$1
    local context=$2
    local out=$3
    local target
    local -a opts=(
        --no-color
        --no-ext-diff
        --no-textconv
        --src-prefix=a/
        --dst-prefix=b/
        --unified="$context"
        --inter-hunk-context=0
    )
    local status=0

    if ! is_tracked "$rel" && [[ -L "$repo_root/$rel" ]]; then
        file_tracked=false
        target=$(readlink -- "$repo_root/$rel") || return $?
        {
            printf 'diff --git a/%s b/%s\n' "$rel" "$rel"
            printf 'new file mode 120000\n'
            printf -- '--- /dev/null\n'
            printf '+++ b/%s\n' "$rel"
            printf '@@ -0,0 +1 @@\n'
            printf '+%s\n' "$target"
            printf '%s\n' '\ No newline at end of file'
        } > "$out"
        return 0
    fi

    if is_tracked "$rel"; then
        file_tracked=true
        git -C "$repo_root" diff "${opts[@]}" -- "$rel" > "$out" || return $?
    else
        file_tracked=false
        git -C "$repo_root" diff "${opts[@]}" --no-index -- /dev/null "$rel" > "$out" || status=$?
        (( status <= 1 )) || return "$status"
    fi
    return 0
}

scan_secrets_file() {
    local diff=$1
    local label=$2
    local matches

    matches=$(grep -nEi "$SECRET_RE" "$diff" || true)
    if [[ -n "$matches" ]]; then
        warn "possible secret in '$label'; review before committing:"
        printf '%s\n' "$matches" >&2
    fi
}

warn_binary() {
    local diff=$1
    local label=$2

    if grep -qE '^Binary files |^GIT binary patch' "$diff"; then
        warn "binary file '$label'; stage it in its own commit"
    fi
}

# Whole-path mode: stage every validated path with git add semantics.
stage_paths() {
    local dry_run=$1
    local context=$2
    shift 2
    local -a inputs=("$@")
    local -a rels=()
    local path rel check_diff
    local changed=0

    (( ${#inputs[@]} > 0 )) || die "missing path"

    # Validate every path before staging any.
    for path in "${inputs[@]}"; do
        rel=$(resolve_path "$path") || exit $?
        rels+=("$rel")
    done

    check_diff="$tmp_dir/check.patch"

    report_secret_files "${rels[@]}"

    for rel in "${rels[@]}"; do
        if ! path_diff_to_file "$rel" "$context" "$check_diff"; then
            die "git diff failed for '$rel'"
        fi

        if [[ -s "$check_diff" ]]; then
            changed=$((changed + 1))
            scan_secrets_file "$check_diff" "$rel"
            warn_binary "$check_diff" "$rel"
        fi

        if [[ "$dry_run" == true ]]; then
            printf 'path: %s\n' "$rel"
            if [[ -s "$check_diff" ]]; then
                cat -- "$check_diff"
            else
                printf '  (no changes)\n'
            fi
        fi
    done

    if [[ "$dry_run" == true ]]; then
        return 0
    fi

    if (( changed == 0 )); then
        printf 'nothing to stage\n'
        return 0
    fi

    if ! git -C "$repo_root" add -- "${rels[@]}"; then
        die "git add failed"
    fi

    printf 'staged %d path(s): %s\n' "${#rels[@]}" "${rels[*]}"
}

make_diff() {
    local context=$1

    if ! path_diff_to_file "$file_rel" "$context" "$diff_file"; then
        die "git diff failed for '$file_rel'"
    fi
    if [[ ! -s "$diff_file" ]]; then
        die "no unstaged changes in '$file_rel'"
    fi
}

check_diff_shape() {
    if grep -qE '^deleted file mode ' "$diff_file"; then
        die "deleted file; stage it whole with: $PROG -- '$file_rel'"
    fi

    if grep -qE '^(rename|copy) (from|to) ' "$diff_file"; then
        die "rename or copy detected; stage the old and new paths together with $PROG"
    fi
}

warn_mode_change() {
    if grep -qE '^(old mode|new mode) ' "$diff_file"; then
        warn "mode change in '$file_rel' is left unstaged; stage it separately"
    fi
}

list_hunks() {
    awk '
        /^@@/ {
            h++
            printf "hunk %d: %s\n", h, $0
            next
        }
        h > 0 { printf "  %s\n", $0 }
    ' "$diff_file"
}

build_selection() {
    local select_all=$1
    shift
    local -a args=("$@")
    local -a parts=()
    local arg start end n i

    if [[ "$select_all" == true ]]; then
        for ((i = 1; i <= hunk_count; i++)); do
            parts+=("$i")
        done
    else
        (( ${#args[@]} > 0 )) || die "no hunks selected; pass hunk numbers or --all (use --list to see them)"

        for arg in "${args[@]}"; do
            if [[ "$arg" =~ ^([0-9]+)-([0-9]+)$ ]]; then
                start=$((10#${BASH_REMATCH[1]}))
                end=$((10#${BASH_REMATCH[2]}))
                (( start >= 1 && end >= start )) || die "invalid hunk range '$arg'"
                for ((i = start; i <= end; i++)); do
                    (( i <= hunk_count )) || die "hunk $i is out of range (1-$hunk_count)"
                    parts+=("$i")
                done
            elif [[ "$arg" =~ ^[0-9]+$ ]]; then
                n=$((10#$arg))
                (( n >= 1 && n <= hunk_count )) || die "hunk $arg is out of range (1-$hunk_count)"
                parts+=("$n")
            else
                die "invalid hunk selector '$arg'; use N or N-M"
            fi
        done
    fi

    local IFS=,
    printf '%s' "${parts[*]}"
}

build_patch() {
    local selection=$1

    awk -v sel="$selection" '
        BEGIN {
            n = split(sel, a, ",")
            for (i = 1; i <= n; i++) want[a[i]] = 1
            h = 0
        }
        h == 0 && /^(old mode|new mode) / { next }
        /^@@/ { h++ }
        h == 0 { print; next }
        want[h] { print }
    ' "$diff_file" > "$patch_file"

    if [[ ! -s "$patch_file" ]] || ! grep -q '^@@' "$patch_file"; then
        die "internal error: selected patch is empty"
    fi
}

check_patch() {
    if ! git -C "$repo_root" apply "${apply_options[@]}" --check "$patch_file"; then
        die "the selected hunks do not apply cleanly to the index"
    fi
}

apply_patch() {
    check_patch

    if ! git -C "$repo_root" apply "${apply_options[@]}" "$patch_file"; then
        die "git apply failed"
    fi
}

# Single-file mode: list hunks or stage selected hunks.
stage_hunks() {
    local input=$1
    local context=$2
    local list_only=$3
    local select_all=$4
    local dry_run=$5
    shift 5
    local -a hunk_args=("$@")
    local selection

    file_rel=$(resolve_path "$input") || exit $?

    report_secret_files "$file_rel"

    diff_file="$tmp_dir/diff.patch"
    patch_file="$tmp_dir/selected.patch"

    if [[ -L "$repo_root/$file_rel" ]]; then
        die "symlink; stage it whole with: $PROG -- '$file_rel'"
    fi

    make_diff "$context"
    check_diff_shape
    hunk_count=$(grep -c '^@@' "$diff_file" || true)

    if (( hunk_count == 0 )); then
        die "no textual hunks in '$file_rel'; stage it whole with: $PROG -- '$file_rel'"
    fi

    warn_mode_change

    if [[ "$list_only" == true ]]; then
        if [[ "$file_tracked" == false ]]; then
            warn "untracked file: one hunk covers every added line; use the patch method to stage part of it"
        fi
        printf 'file: %s\n' "$file_rel"
        printf 'hunks: %d\n' "$hunk_count"
        list_hunks
        return 0
    fi

    selection=$(build_selection "$select_all" ${hunk_args[@]+"${hunk_args[@]}"})
    build_patch "$selection"
    scan_secrets_file "$patch_file" "$file_rel"

    if [[ "$dry_run" == true ]]; then
        check_patch
        cat -- "$patch_file"
        return 0
    fi

    apply_patch

    local count
    count=$(grep -c '^@@' "$patch_file" || true)
    printf 'staged %d hunk(s) from %s\n' "$count" "$file_rel"
}

main() {
    local context=0
    local list_only=false
    local select_all=false
    local force_hunks=false
    local force_paths=false
    local dry_run=false
    local -a positional=()

    while (( $# > 0 )); do
        case "$1" in
            -l|--list)
                list_only=true
                shift
                ;;
            -a|--all)
                select_all=true
                shift
                ;;
            -H|--hunks)
                force_hunks=true
                shift
                ;;
            -P|--paths)
                force_paths=true
                shift
                ;;
            -c|--context)
                (( $# >= 2 )) || die "$1 requires a value"
                context=$2
                shift 2
                ;;
            --context=*)
                context=${1#*=}
                shift
                ;;
            -n|--dry-run)
                dry_run=true
                shift
                ;;
            -h|--help)
                usage
                exit 0
                ;;
            --)
                shift
                positional+=("$@")
                break
                ;;
            -*)
                die "unknown option '$1' (see --help)"
                ;;
            *)
                positional+=("$1")
                shift
                ;;
        esac
    done

    (( ${#positional[@]} > 0 )) || { usage >&2; die "missing path"; }
    [[ "$context" =~ ^[0-9]+$ ]] || die "context must be a non-negative integer"
    context=$((10#$context))

    if [[ "$force_paths" == true && ( "$list_only" == true || "$select_all" == true || "$force_hunks" == true ) ]]; then
        die "cannot combine --paths with --list, --all, or --hunks"
    fi

    apply_options=(--cached --recount)
    if (( context == 0 )); then
        apply_options+=(--unidiff-zero)
    fi

    repo_root=$(git rev-parse --show-toplevel 2>/dev/null) || die "not a git repository"
    repo_root=$(CDPATH= cd -P -- "$repo_root" && pwd -P) || die "cannot resolve repository root"

    tmp_dir=$(mktemp -d) || die "cannot create temporary directory"
    diff_file="$tmp_dir/diff.patch"
    patch_file="$tmp_dir/selected.patch"

    local input=${positional[0]}
    local -a rest=()
    if (( ${#positional[@]} > 1 )); then
        rest=("${positional[@]:1}")
    fi

    if [[ "$list_only" == true ]]; then
        (( ${#positional[@]} == 1 )) || die "cannot combine --list with extra paths or hunk numbers"
        stage_hunks "$input" "$context" true false "$dry_run"
        return 0
    fi

    if [[ "$select_all" == true ]]; then
        (( ${#positional[@]} == 1 )) || die "cannot combine --all with extra paths; pass bare paths to stage whole files"
        stage_hunks "$input" "$context" false true "$dry_run"
        return 0
    fi

    if [[ "$force_paths" == true ]]; then
        stage_paths "$dry_run" "$context" "${positional[@]}"
        return 0
    fi

    local hunk_mode=false
    if [[ "$force_hunks" == true ]]; then
        hunk_mode=true
    elif (( ${#rest[@]} > 0 )); then
        hunk_mode=true
        local arg
        for arg in "${rest[@]}"; do
            if [[ ! "$arg" =~ ^[0-9]+(-[0-9]+)?$ ]]; then
                hunk_mode=false
                break
            fi
        done
    fi

    if [[ "$hunk_mode" == true ]]; then
        (( ${#rest[@]} > 0 )) || die "no hunks selected; pass hunk numbers or --all (use --list to see them)"
        stage_hunks "$input" "$context" false false "$dry_run" "${rest[@]}"
        return 0
    fi

    stage_paths "$dry_run" "$context" "${positional[@]}"
}

main "$@"
