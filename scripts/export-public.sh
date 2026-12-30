#!/bin/sh
# Copies the files that may be public, as they are in the last commit, into the public folder.
# Usage: sh scripts/export-public.sh <public folder, already a git repository>
# Anything not named in FILES stays private.
set -eu

FILES="README.md LICENSE THIRD-PARTY-NOTICES.md docs/release-notes docs/readme.png
src src-tauri scripts index.html package.json package-lock.json tsconfig.json
tsconfig.node.json vite.config.ts .gitignore"

fail() {
  echo "Nothing exported: $1" >&2
  exit 1
}

[ $# -eq 1 ] || fail "give the public folder as the only argument"
source=$(cd "$(dirname "$0")/.." && pwd -P)
[ -d "$1/.git" ] || fail "$1 is not a git repository"
target=$(cd "$1" && pwd -P)
[ "$target" != "$source" ] || fail "the public folder is this folder"
cd "$source"
[ -z "$(git status --porcelain)" ] || fail "there are uncommitted changes"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# git archive stops here, before anything is touched, when a listed file is not in the commit.
git archive --format=tar -o "$work/public.tar" HEAD -- $FILES

# Remove the last export first, so a file deleted here does not stay public.
for path in $FILES; do
  rm -rf "${target:?}/$path"
done
tar -xf "$work/public.tar" -C "$target"
echo "Exported $(git rev-parse --short HEAD) to $target"
