#!/usr/bin/env bash
set -euo pipefail

mkdir -p dist/pages/workstation dist/pages/projects
cp dist/mobile-listener/index.html dist/pages/index.html
cp dist/workstation/{index.html,README.txt,LICENSE.txt} dist/pages/workstation/
cp dist/mvp-test-projects/*.json dist/pages/projects/
cmp dist/workstation/index.html dist/pages/workstation/index.html
test -s dist/pages/index.html
test -s dist/pages/workstation/index.html
test "$(find dist/pages/projects -maxdepth 1 -name '*.json' | wc -l)" -eq 11
touch dist/pages/.nojekyll
# XenCore publishes /lib/ (its math and XenSound) with npm run build:lib after this script.
git rev-parse HEAD > dist/pages/workstation/version.txt
