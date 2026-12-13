#!/usr/bin/env bash
# Add .gift/ to the global git ignore file, so a project's .gift folder of
# scripts is never committed by accident.
#
#   ./ignore_gift.sh
#
# Uses the file core.excludesfile already points at. When none is set, creates
# ~/.gitignore_global and points core.excludesfile at it. Safe to run again:
# the entry is added only once.
set -euo pipefail

ENTRY=".gift/"

for arg in "$@"; do
    case "$arg" in
        -h|--help)
            sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
            exit 0
            ;;
        *) echo "unknown option: $arg" >&2; exit 2 ;;
    esac
done

if ! command -v git >/dev/null 2>&1; then
    echo "error: git not found." >&2
    exit 1
fi

IGNORE_FILE="$(git config --global --get core.excludesfile || true)"

if [ -z "$IGNORE_FILE" ]; then
    IGNORE_FILE="$HOME/.gitignore_global"
    echo "==> core.excludesfile not set; using $IGNORE_FILE"
    git config --global core.excludesfile "$IGNORE_FILE"
fi

# git expands a leading ~ in core.excludesfile; do the same here.
case "$IGNORE_FILE" in
    "~")   IGNORE_FILE="$HOME" ;;
    "~/"*) IGNORE_FILE="$HOME/${IGNORE_FILE#\~/}" ;;
esac

mkdir -p "$(dirname "$IGNORE_FILE")"
touch "$IGNORE_FILE"

# .gift, .gift/, /.gift and /.gift/ all already cover the folder.
if grep -qxE '/?\.gift/?' "$IGNORE_FILE"; then
    echo "$ENTRY is already in $IGNORE_FILE"
    exit 0
fi

# Don't glue the entry onto a last line that has no newline.
if [ -s "$IGNORE_FILE" ] && [ -n "$(tail -c 1 "$IGNORE_FILE")" ]; then
    printf '\n' >> "$IGNORE_FILE"
fi

printf '%s\n' "$ENTRY" >> "$IGNORE_FILE"
echo "==> Added $ENTRY to $IGNORE_FILE"
