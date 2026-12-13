#!/usr/bin/env bash
set -euo pipefail

mkdir -p dist/pages/workstation dist/pages/projects dist/pages/lib
cp dist/mobile-listener/index.html dist/pages/index.html
cp dist/workstation/{index.html,README.txt,LICENSE.txt} dist/pages/workstation/
cp dist/mvp-test-projects/*.json dist/pages/projects/
# Stable URL for other sites: /XenCore/lib/xen-tune-core.browser.js (ES module).
cp public/xen-tune-core.browser.js dist/pages/lib/xen-tune-core.browser.js
cmp dist/workstation/index.html dist/pages/workstation/index.html
test -s dist/pages/index.html
test -s dist/pages/workstation/index.html
cmp public/xen-tune-core.browser.js dist/pages/lib/xen-tune-core.browser.js
node --input-type=module -e "const m = await import('./dist/pages/lib/xen-tune-core.browser.js'); if (Object.keys(m).length === 0) throw new Error('library bundle has no exports');"
test "$(find dist/pages/projects -maxdepth 1 -name '*.json' | wc -l)" -eq 11
touch dist/pages/.nojekyll
git rev-parse HEAD > dist/pages/workstation/version.txt
git rev-parse HEAD > dist/pages/lib/version.txt
