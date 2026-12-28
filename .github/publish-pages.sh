#!/usr/bin/env bash
# Run from the XenStudio checkout after pushing changes to dev or merging into main, as in IntroToXen.
# Builds main for the root of the site and dev for the folder dev/, from the remote branches and without touching
# the working tree, and pushes both as the branch gh-pages. Nothing is pushed if a build or its checks fail.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
case "$(git remote get-url origin | tr '[:upper:]' '[:lower:]')" in
  https://github.com/nickvuci/xenstudio|https://github.com/nickvuci/xenstudio.git|git@github.com:nickvuci/xenstudio.git) ;;
  *) echo 'Run this inside NickVuci/XenStudio.' >&2; exit 1 ;;
esac
git fetch origin +refs/heads/main:refs/remotes/origin/main +refs/heads/dev:refs/remotes/origin/dev
live=$(git rev-parse origin/main)
preview=$(git rev-parse origin/dev)
work=$(mktemp -d)
trap 'for b in main dev; do git worktree remove --force "$work/$b" 2>/dev/null || true; done; rm -rf "$work"' EXIT
build() {   # branch, commit
  git worktree add -q --detach "$work/$1" "$2"
  # Each page has to know its own commit.
  (cd "$work/$1" && export GITHUB_SHA="$2" && npm ci --no-audit --no-fund && npm test && npm run build:site && npm run test:smoke) >"$work/$1.log" 2>&1 \
    || { tail -40 "$work/$1.log" >&2; echo "$1 did not build. Nothing was published." >&2; exit 1; }
  test "$(cat "$work/$1/dist/pages/version.txt")" = "$2"
}
build main "$live"
build dev "$preview"
if [ -e "$work/main/dist/pages/dev" ]; then echo 'main already has a dev path. Stopping to protect its content.' >&2; exit 1; fi
mv "$work/main/dist/pages" "$work/site"
mv "$work/dev/dist/pages" "$work/site/dev"
tree=$(export GIT_INDEX_FILE="$work/index"; git --work-tree="$work/site" add -A -f . && git write-tree)
parents=()
if git ls-remote --exit-code --heads origin gh-pages >/dev/null; then
  git fetch origin +refs/heads/gh-pages:refs/remotes/origin/gh-pages
  last=$(git rev-parse origin/gh-pages)
  if [ "$(git rev-parse "$last^{tree}")" = "$tree" ]; then echo 'Pages already up to date.'; exit 0; fi
  parents=(-p "$last")
fi
commit=$(git commit-tree "$tree" "${parents[@]}" -m "Publish main ${live:0:8} and preview dev ${preview:0:8} under /dev/")
git push origin "$commit:refs/heads/gh-pages"
