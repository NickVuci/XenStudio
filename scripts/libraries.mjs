// Moves the Studio to other versions of its libraries: XenCore, XenSound and XenRoll.
//   npm run libraries                           pin the newest release of each and install it
//   npm run libraries -- ../XenCore ../XenRoll  try your own copies (of any of them), without pinning anything;
//                                               npm ci puts the pinned versions back
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const LIBRARIES = {xencore: 'NickVuci/XenCore', '@nickvuci/xensound': 'NickVuci/XenSound', xenroll: 'NickVuci/XenRoll'};
function npm(...args) {
  const cli = process.env.npm_execpath;   // set by npm run; works the same on Windows
  execFileSync(cli ? process.execPath : 'npm', [...(cli ? [cli] : []), ...args, '--no-audit', '--no-fund'], {cwd: root, stdio: 'inherit'});
}
const parts = tag => tag.slice(1).split('.').map(Number);
const newer = (a, b) => { const x = parts(a), y = parts(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };

/** The newest vN.N.N release in the output of git ls-remote, as {tag, commit}, or undefined. */
export const newestRelease = refs => [...refs.matchAll(/^([0-9a-f]{40})\trefs\/tags\/(v\d+\.\d+\.\d+)$/gm)]
  .map(([, commit, tag]) => ({tag, commit})).sort((a, b) => newer(a.tag, b.tag)).at(-1);

function pinNewest() {
  const read = file => JSON.parse(readFileSync(resolve(root, file), 'utf8'));
  const pins = read('package.json').devDependencies, moves = [], said = [];
  for (const [name, repo] of Object.entries(LIBRARIES)) {
    const release = newestRelease(execFileSync('git', ['ls-remote', '--tags', '--refs', 'https://github.com/' + repo + '.git'], {encoding: 'utf8'}));
    const old = pins[name].split('#')[1];
    if (!release) said.push(name + ': no release yet, still ' + old);
    else if (release.tag === old) said.push(name + ': ' + old + ' is the newest');
    else { moves.push({name, repo, ...release}); said.push(name + ': ' + old + ' → ' + release.tag); }
  }
  // Named one by one: npm install on its own keeps the commit it already has, whatever package.json says.
  if (moves.length) npm('install', '--save-dev', ...moves.map(m => m.name + '@github:' + m.repo + '#' + m.tag));
  const installed = read('package-lock.json').packages;
  for (const m of moves) if (!installed['node_modules/' + m.name].resolved.endsWith('#' + m.commit)) throw new Error('npm did not move ' + m.name + ' to ' + m.tag + '.');
  console.log(said.join('\n'));
}

function tryCopies(folders) {
  for (const folder of folders) {
    const manifest = resolve(folder, 'package.json');
    const name = existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).name;
    if (!(name in LIBRARIES)) throw new Error(folder + ' is not a copy of XenCore, XenSound or XenRoll.');
  }
  // Packed and copied in, as a release would be: a link would give the others a second XenCore.
  npm('install', '--no-save', '--install-links', ...folders.map(folder => resolve(folder)));
  console.log('Installed from ' + folders.join(' and ') + '. Nothing is pinned; npm ci puts the pinned versions back.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const folders = process.argv.slice(2);
  if (folders.length) tryCopies(folders); else pinNewest();
}
