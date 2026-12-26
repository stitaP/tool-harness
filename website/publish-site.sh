#!/bin/sh
# Build and test the website, then push it to the gh-pages branch. Your working tree and current branch are not touched.
set -eu
cd "$(dirname "$0")/.."
node -e 'import("./website/site.config.mjs").then(({site:{firebase:f}})=>{if(!f.apiKey||!f.projectId){console.error("website/firebase.json is missing: see website/README.md");process.exit(1)}})'
node --test website/test/site.test.mjs
node website/build.mjs
git fetch -q origin gh-pages 2>/dev/null || true
gitdir=$(git rev-parse --absolute-git-dir); index=$(mktemp -u); trap 'rm -f "$index"' EXIT
(cd website/dist && GIT_INDEX_FILE=$index git --git-dir="$gitdir" --work-tree=. add -A -f .)
tree=$(GIT_INDEX_FILE=$index git write-tree)
parent=$(git rev-parse -q --verify refs/remotes/origin/gh-pages || true)
commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "Publish documentation website")
if [ "${1:-}" = "--dry-run" ]; then git ls-tree -r --name-only "$commit"; echo "dry run: nothing pushed"; exit 0; fi
git push origin "$commit:refs/heads/gh-pages"
