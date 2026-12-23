#!/bin/sh
# Verifies that the committed bach binary matches the current Blood sources.
set -eu

export PATH="$HOME/.blood/bin:$PATH"
target="git-commit/bin/bach"
tmp=$(mktemp)
committed=$(mktemp)
trap 'rm -f "$tmp" "$committed"' EXIT

blood build bach.main -o "$tmp" >/dev/null
if ! cmp -s "$tmp" "$target"; then
    echo "check-bin: $target is stale; run: blood build bach.main -o $target" >&2
    exit 1
fi

if [ "${CI:-}" = true ]; then
    git show "HEAD:$target" > "$committed"
    if ! cmp -s "$committed" "$target"; then
        echo "check-bin: $target differs from HEAD" >&2
        exit 1
    fi
fi

echo "check-bin: $target is fresh"
