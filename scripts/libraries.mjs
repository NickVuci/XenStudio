// Moves the Studio to other versions of XenCore and XenSound.
//   npm run libraries                            pin the newest release of each and install it
//   npm run libraries -- ../XenCore ../XenSound  try your own copies (one or both), without pinning anything;
//                                                npm ci puts the pinned versions back
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const LIBRARIES = {xencore: 'https://github.com/NickVuci/XenCore.git', '@nickvuci/xensound': 'https://github.com/NickVuci/XenSound.git'};
function npm(...args) {
  const cli = process.env.npm_execpath;   // set by npm run; works the same on Windows
  execFileSync(cli ? process.execPath : 'npm', [...(cli ? [cli] : []), ...args, '--no-audit', '--no-fund'], {cwd: root, stdio: 'inherit'});
}
const parts = tag => tag.slice(1).split('.').map(Number);
const newer = (a, b) => { const x = parts(a), y = parts(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };

/** The newest vN.N.N tag in the output of git ls-remote, or undefined. */
export const newestTag = refs => [...refs.matchAll(/refs\/tags\/(v\d+\.\d+\.\d+)$/gm)].map(m => m[1]).sort(newer).at(-1);

function pinNewest() {
  const path = resolve(root, 'package.json'), manifest = JSON.parse(readFileSync(path, 'utf8')), said = [];
  for (const [name, url] of Object.entries(LIBRARIES)) {
    const tag = newestTag(execFileSync('git', ['ls-remote', '--tags', '--refs', url], {encoding: 'utf8'}));
    const [repo, old] = manifest.devDependencies[name].split('#');
    if (!tag) said.push(name + ': no release yet, still ' + old);
    else if (tag === old) said.push(name + ': ' + tag + ' is the newest');
    else { manifest.devDependencies[name] = repo + '#' + tag; said.push(name + ': ' + old + ' → ' + tag); }
  }
  writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n');
  npm('install');
  console.log(said.join('\n'));
}

function tryCopies(folders) {
  for (const folder of folders) {
    const manifest = resolve(folder, 'package.json');
    const name = existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).name;
    if (!(name in LIBRARIES)) throw new Error(folder + ' is not a copy of XenCore or XenSound.');
  }
  // Packed and copied in, as a release would be: a link would give XenSound a second XenCore.
  npm('install', '--no-save', '--install-links', ...folders.map(folder => resolve(folder)));
  console.log('Installed from ' + folders.join(' and ') + '. Nothing is pinned; npm ci puts the pinned versions back.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const folders = process.argv.slice(2);
  if (folders.length) tryCopies(folders); else pinNewest();
}
