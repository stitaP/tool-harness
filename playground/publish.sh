#!/bin/bash
# Build the playground from the code on GitHub's main branch and push it to the small `playground` branch that StackBlitz
# opens. Your working tree is not touched. Try it first: playground/publish.sh --dry-run
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD; tmp=$(mktemp -d); trap 'cd "$root"; git worktree remove --force "$tmp/src" 2>/dev/null || true; rm -rf "$tmp"' EXIT
git fetch -q origin main; git worktree add -q --detach "$tmp/src" origin/main; from=$(git rev-parse --short origin/main)
mkdir -p "$tmp/src/node_modules/@esbuild"
esbuild=$(node -p 'require("path").dirname(require("module").createRequire(process.cwd()+"/playground/x.js").resolve("esbuild/package.json"))')
ln -s "$esbuild" "$tmp/src/node_modules/esbuild"
(cd "$tmp/src" && node playground/check.mjs && node playground/build.mjs "$tmp/out")
gitdir=$(git rev-parse --absolute-git-dir); export GIT_INDEX_FILE="$tmp/index"
(cd "$tmp/out" && git --git-dir="$gitdir" --work-tree=. add -A -f .)
tree=$(git write-tree); unset GIT_INDEX_FILE
git ls-tree -r --name-only "$tree"
n=$(git ls-tree -r --name-only "$tree" | wc -l); [ "$n" -le 80 ] || { echo "$n files: this is not the playground package" >&2; exit 1; }
if git grep -lF "$HOME" "$tree"; then echo "a file names a folder on this computer" >&2; exit 1; fi
if [ "${1:-}" = "--dry-run" ]; then echo "dry run: nothing pushed"; exit 0; fi
git fetch -q origin playground 2>/dev/null || true; parent=$(git rev-parse -q --verify refs/remotes/origin/playground || true)
commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "BuildBanyan playground, built from $from")
git push origin "$commit:refs/heads/playground"
