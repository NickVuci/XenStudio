// B.05.9 project set. The D-036 source projects stay byte-identical.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import * as math from '../../../packages/xen-math/index.mjs';
import * as music from '../../../packages/xen-music/index.mjs';
import {instantiate, getPreset} from '../../../packages/xen-audio/sound/index.mjs';
import * as X from '../../../packages/xen-audio/xensound/index.mjs';
import * as D from '../sound-document.mjs';
import {createPitchDocument, decodePitchDocument, encodePitchDocument, projectEventIds} from '../pitch-document.mjs';

const output = resolve(process.argv[2] ?? 'dist/xensound-test-projects');
const source = resolve(process.argv[3] ?? 'dist/mvp-test-projects');
const generator = fileURLToPath(new URL('./generate-mvp-projects.mjs', import.meta.url));
execFileSync(process.execPath, [generator, source], {stdio: 'inherit'});
await mkdir(output, {recursive: true});

const harmonic = instantiate(X.getXensoundPreset('xs.additive-harmonic'), {instanceId: 'harmonic'});
const bar = instantiate(X.getXensoundPreset('xs.additive-bar'), {instanceId: 'bar'});
const odd = instantiate(X.getXensoundPreset('xs.additive-odd'), {instanceId: 'odd'});
const keys = instantiate(X.getXensoundPreset('xs.pm-keys'), {instanceId: 'keys'});
const reed = instantiate(getPreset('xs.reed'), {instanceId: 'reed'});
const soft = instantiate(getPreset('xs.soft-sine'), {instanceId: 'soft'});
const cases = [];
const plain = text => {
  const {sound, ...musicFields} = JSON.parse(text);
  return JSON.stringify(musicFields);
};

async function save(name, description, doc, instruments, decorate = sound => sound) {
  const ids = projectEventIds(doc.project);
  let sound = D.setDefaultInstrument(instruments.reduce(D.addInstrument, D.emptySound()), instruments[0].instanceId);
  for (let i = 1; i < instruments.length; i++)
    sound = D.assignInstrument(sound, ids.filter((_, index) => index % instruments.length === i), instruments[i].instanceId);
  const wire = encodePitchDocument(createPitchDocument({...doc, sound: decorate(sound, ids)}));
  assert.equal(encodePitchDocument(decodePitchDocument(wire)), wire, name + ' canonical round trip');
  assert.equal(plain(wire), plain(encodePitchDocument(doc)), name + ' preserves musical bytes');
  await writeFile(resolve(output, name + '.json'), wire);
  cases.push({name, description, events: ids.length, instruments: instruments.map(inst => inst.name)});
}

const plans = [
  ['01-freeform', [soft, bar]], ['02-12edo', [keys, reed]], ['03-22edo', [harmonic, keys]],
  ['04-just-intonation', [harmonic, bar]], ['05-mos', [keys, soft]],
  ['06-non-octave', [odd, bar]], ['07-concurrent-tonal', [harmonic, reed, bar]],
  ['08-symbolic-anchors', [soft, bar, keys]], ['09-xen-rhythm', [reed, keys, odd]],
  ['10-representative-performance', [harmonic, soft, bar, keys]]
];
const originals = JSON.parse(await readFile(resolve(source, 'manifest.json'), 'utf8'));
for (const [name, instruments] of plans) {
  const doc = decodePitchDocument(await readFile(resolve(source, name + '.json'), 'utf8'));
  const description = originals.find(entry => entry.name === name).description;
  await save(name, description, doc, instruments, (sound, ids) => {
    if (name === '01-freeform') return D.setExpression(sound, ids[0], {automation: {
      'amp.level': {knots: [{t: 0, v: -12}, {t: 0.25, v: 0}, {t: 1.25, v: -6}], interpolation: 'db'},
      'pitch.offset': {timeBase: 'absolute', knots: [{t: 0, v: 0}, {t: .5, v: 25}, {t: 1, v: -10}]}
    }, modulators: [{type: 'lfo', target: 'pitch.offset', rateHz: 4.5, depth: 14, fadeIn: .2}]});
    if (name === '09-xen-rhythm') {
      const edited = D.setExpression(sound, ids[0], {automation: {
        'pitch.offset': {timeBase: 'rhythmic', knots: [{t: 0, v: 0}, {t: 1, v: 35}, {t: 2, v: 0}]}
      }});
      return D.setRouting(D.setMix(edited, {buses: [{busId: 'tonal', inserts: [{type: 'compressor'},
        {type: 'delay', time: .11, feedback: .25}]}]}), reed.instanceId, 'tonal');
    }
    return sound;
  });
}

const exact = (n, d = 1n) => math.normalizeIntervalValue(math.makeRationalExpr(math.BigRational.from(n, d)));
const generators = [exact(2n), math.powerIntervalValue(exact(5n), math.BigRational.from(1n, 4n))];
const mapping = math.createRegularTemperamentMapping(math.createTemperamentSubgroup([2n, 3n, 5n].map(n => exact(n))),
  [[1n,1n,0n], [0n,1n,4n]]);
const tuning = math.createTemperamentGeneratorTuning(mapping, generators);
const scale = math.createScaleFromTemperament({id: 'meantone', period: exact(2n), tuning,
  members: [{id: 'root', interval: exact(1n)}, {id: 'third', interval: exact(5n,4n)}, {id: 'fifth', interval: exact(3n,2n)}]});
const context = math.createPitchIdentityContext([{id: 'R', hz: 220}],
  math.createPitchReferenceCollection([math.createScalePitchReference('meantone', scale, 220)]),
  [{referenceId: 'meantone', rootId: 'R'}]);
const events = ['root','third','fifth'].map((memberId, i) => music.reconstructPitchContour({anchor: 'seconds',
  id: memberId, start: i === 0 ? 0 : .1, duration: .8, amplitude: .1, knotIndex: 0, displacementCents: 0,
  pitchAnchor: math.degreePitchIdentity({referenceId: 'meantone', memberId, periodIndex: 0n}),
  offsets: [{offsetSeconds: 0, cents: 0}]}, context));
const tempered = instantiate({definition: {id: 'xs.additive', version: 1}, values: {
  spectrum: X.temperedSpectrum({primes: [2,3,5], mapping: [[1,1,0],[0,1,4]], generators: generators.map(math.intervalValueKey)}, 6)
}}, {instanceId: 'tempered', name: 'Quarter-comma meantone partials'});
await save('11-temperament', 'Exact quarter-comma meantone pitches and a frozen temperament-derived spectrum.',
  createPitchDocument({project: music.createPitchContourProject({context, events})}), [tempered, bar]);
await writeFile(resolve(output, 'manifest.json'), JSON.stringify(cases, null, 2) + '\n');
console.log('Validated and wrote ' + cases.length + ' XenSound musical projects.');
