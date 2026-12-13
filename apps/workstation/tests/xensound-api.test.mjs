// XenStudio uses XenSound only through its five public entry points (XenSound decision D-044).
// Every other file under packages/xen-audio is internal to XenSound and can change without notice.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const PUBLIC = new Set(['index.mjs', 'instruments.mjs', 'synthesis.mjs', 'offline.mjs', 'analysis.mjs']);
const apps = fileURLToPath(new URL('../../', import.meta.url));

function* sources(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (/\.(mjs|js|html)$/.test(name)) yield path;
  }
}

test('XenSound is imported only through its public entry points', () => {
  const offenders = [];
  for (const file of sources(apps)) {
    const text = readFileSync(file, 'utf8');
    for (const [, path] of text.matchAll(/packages\/xen-audio\/([A-Za-z0-9_./-]+\.m?js)/g))
      if (!PUBLIC.has(path)) offenders.push(relative(apps, file) + ': packages/xen-audio/' + path);
  }
  assert.deepEqual(offenders, []);
});

test('the public entry points exist in the staged XenSound package', async () => {
  for (const file of PUBLIC) await import(new URL('../../../packages/xen-audio/' + file, import.meta.url));
});
