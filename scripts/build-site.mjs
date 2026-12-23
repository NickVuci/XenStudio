// Builds what GitHub Pages serves at https://nickvuci.github.io/XenStudio/, in dist/pages/:
//   index.html    the app: the same single file as npm run build makes
//   version.txt   the commit it was built from; an open, untouched Studio reads it to update itself
//   listening/    the Listening Lab: XenCore's ten sample pieces to hear on any device
import {cp, copyFile, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
await rm('dist/pages', {recursive: true, force: true});
await import('./build.mjs');
await import('./build-listening.mjs');
await mkdir('dist/pages/listening', {recursive: true});
await cp('dist/xenstudio', 'dist/pages', {recursive: true});
await copyFile('dist/listening/index.html', 'dist/pages/listening/index.html');
await writeFile('dist/pages/.nojekyll', '');

// The update check compares this file with the commit inside the page, so they have to agree.
const [page, version] = await Promise.all(['index.html', 'version.txt'].map(name => readFile('dist/pages/' + name, 'utf8')));
if (!page.includes(JSON.stringify(version.trim()))) throw new Error('version.txt does not match the build inside index.html.');
console.log('Built dist/pages (' + version.trim() + ').');
