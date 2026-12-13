// XenSound Studio composition projects (M4). Four short pieces that exercise the hybrid engine in
// xenharmonic settings; every file is a normal xen-workstation-project-v1 document with xs.hybrid@1
// instruments in `sound` (no schema change). Test-only authoring; no production imports of this module.
//   node apps/workstation/tests/generate-studio-projects.mjs [output dir]   (default dist/xensound-studio-projects)
import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import * as music from '../../../packages/xen-music/index.mjs';
import * as rhythm from '../../../packages/xen-rhythm/index.mjs';
import {instantiate} from '../../../packages/xen-audio/sound/index.mjs';
import * as X from '../../../packages/xen-audio/xensound/index.mjs';
import * as D from '../sound-document.mjs';
import {createPitchDocument, decodePitchDocument, encodePitchDocument, projectEventIds} from '../pitch-document.mjs';
import {proposeTonalContext} from '../tonal-reference.mjs';

const cents = hz => 1200 * Math.log2(hz);
const preset = id => X.HYBRID_PRESETS.find(p => p.presetId === id) ?? assert.fail('missing preset ' + id);
const inst = (id, instanceId) => instantiate(preset(id), {instanceId});
const tone = (id, start, duration, hz, amplitude = .12) => music.createSecondsEvent({id, start, duration, amplitude, pitchCurve: [{offsetSeconds: 0, pitch: cents(hz)}]});
const glide = (id, start, duration, points, amplitude = .12) => music.createSecondsEvent({id, start, duration, amplitude,
  pitchCurve: points.map(([offsetSeconds, hz]) => ({offsetSeconds, pitch: cents(hz)}))});
const beatTone = (id, startBeat, durationBeats, hz, amplitude = .12) => music.createBeatEvent({anchor: 'beats', id, startBeat, durationBeats, amplitude,
  pitchCurve: [{offsetBeats: '0/1', pitch: cents(hz)}]});
const add = (context, spec) => proposeTonalContext(context, {kind: 'create', spec}).context;
const equal = (id, n, period = '2/1', hz = 220) => ({kind: 'equal', referenceId: id, rootId: 'R', newRoot: true, rootHz: hz, period, divisions: String(n)});

/** Build one project: instruments[0] is the default; `parts` maps instance ids to event-id predicates. */
function piece(name, description, project, instruments, parts, extra = {}) {
  let sound = instruments.reduce(D.addInstrument, D.emptySound());
  sound = D.setDefaultInstrument(sound, instruments[0].instanceId);
  const ids = projectEventIds(project);
  for (const [instanceId, match] of Object.entries(parts)) sound = D.assignInstrument(sound, ids.filter(match), instanceId);
  const wire = encodePitchDocument(createPitchDocument({project, sound, ...extra}));
  assert.equal(encodePitchDocument(decodePitchDocument(wire)), wire, name + ' canonical round trip');
  const peak = Math.max(...instruments.map(i => X.hybridCost(i.values)));
  return {name, description, wire, events: ids.length, instruments: instruments.map(i => i.name + ' (' + i.presetOrigin.presetId + ')'),
    maxVoiceCostOVE: Number(peak.toFixed(2))};
}

export function studioProjects() {
  const out = [];

  // 1. 22edo, 5L 2s (porcupine-like 4:1 weights would be 22 units; here the 22edo MOS from the rail).
  const c22 = add(null, equal('edo22', 22));
  const mos = add(c22, {kind: 'mos', referenceId: 'mos', rootId: 'R', newRoot: false, period: '2/1', large: '4', small: '3',
    largeWeight: '3', smallWeight: '2', rotation: '0', mode: ''});
  const s22 = k => 220 * 2 ** (k / 22);
  const melody = [0, 3, 6, 9, 13, 16, 19, 22, 19, 13, 9, 6, 3, 0];   // 7-note MOS steps 3 3 3 4 3 3 3 of 22edo
  const ev1 = [
    ...melody.map((k, i) => tone('m' + i, i * .45, .4, s22(k) * 2, .11)),
    ...[0, 13, 9, 0].map((k, i) => tone('b' + i, i * 1.6, 1.5, s22(k) / 2, .13)),
    ...[[0, 6, 13], [9, 16, 22], [6, 13, 19], [0, 6, 13]].flatMap((chord, i) => chord.map((k, j) => tone('p' + i + j, i * 1.6, 1.55, s22(k), .07)))];
  out.push(piece('studio-01-22edo-mos', 'A 22edo seven-note MOS (steps 3 3 3 4 3 3 3) melody over bass and pad; 22edo lantern lead, porcupine keys pad, satin sub bass.',
    music.createPitchContourProject({context: mos, events: ev1}),
    [inst('xss.22edo-lantern', 'lead'), inst('xss.xen-22-porcupine', 'pad'), inst('xss.satin-sub', 'bass')],
    {pad: id => id.startsWith('p'), bass: id => id.startsWith('b')}));

  // 2. Just intonation against 12edo: the same chords twice, exact JI spectra vs a tempered keys patch.
  const ji = add(null, {kind: 'ratios', referenceId: 'ji', rootId: 'R', newRoot: true, rootHz: 220, period: '2/1', members: 'u 1/1\nt 5/4\np 3/2\nh 7/4\ns 9/8'});
  const jiChords = [[1, 5 / 4, 3 / 2], [1, 5 / 4, 3 / 2, 7 / 4], [3 / 4, 1, 5 / 4]];
  const et = r => 2 ** (Math.round(12 * Math.log2(r)) / 12);
  const ev2 = [
    ...jiChords.flatMap((chord, i) => chord.map((r, j) => tone('ji' + i + j, i * 2.2, 2, 220 * r, .08))),
    ...jiChords.flatMap((chord, i) => chord.map((r, j) => tone('et' + i + j, 7 + i * 2.2, 2, 220 * et(r), .08)))];
  out.push(piece('studio-02-ji-comparison', 'Just 4:5:6, 4:5:6:7 and 3:4:5 chords on otonal JI bells (exact partial provenance), then the same chords in 12edo on tine keys.',
    music.createPitchContourProject({context: ji, events: ev2}),
    [inst('xss.xen-ji-otonal', 'otonal'), inst('xss.keys-tine', 'tempered')], {tempered: id => id.startsWith('et')}));

  // 3. 13edt (tritave) with glides between degrees; non-octave pad and Bohlen–Pierce clarinet.
  const edt = add(null, equal('edt13', 13, '3/1', 196));
  const s13 = k => 196 * 3 ** (k / 13);
  const ev3 = [
    glide('g0', 0, 2.4, [[0, s13(0)], [.6, s13(0)], [1.4, s13(3)], [2.4, s13(4)]], .12),
    glide('g1', 2.4, 2.4, [[0, s13(4)], [.5, s13(6)], [1.6, s13(9)], [2.4, s13(7)]], .12),
    glide('g2', 4.8, 3, [[0, s13(7)], [1, s13(10)], [2.2, s13(13)], [3, s13(13)]], .12),
    ...[0, 6, 10].map((k, i) => tone('pad' + i, 0, 7.8, s13(k) / 3 * 1, .06)),
    ...[0, 2, 4, 6, 7, 9, 10, 13].map((k, i) => tone('pl' + i, 3 + i * .5, .45, s13(k) * 3, .09))];
  out.push(piece('studio-03-13edt-glides', '13edt Bohlen–Pierce glides (no octave); pitch glides keep f0(t) through the clarinet, tritave pad under a 13edt pluck run.',
    music.createPitchContourProject({context: edt, events: ev3}),
    [inst('xss.xen-13edt-bp', 'clarinet'), inst('xss.xen-13edt-pad', 'pad'), inst('xss.xen-13edt-pluck', 'pluck')],
    {pad: id => id.startsWith('pad'), pluck: id => id.startsWith('pl')}));

  // 4. Variable tempo: accelerando then a step; tempo-synced global LFO, sample-and-hold and delay.
  const tempoMap = rhythm.createTempoMap({points: [{beat: 0, bpm: 80, interpolation: 'linear-bpm'}, {beat: 8, bpm: 140, interpolation: 'step'}, {beat: 12, bpm: 100, interpolation: 'step'}]});
  const c12 = add(null, equal('edo12', 12));
  const e12 = k => 220 * 2 ** (k / 12);
  const ev4 = [
    ...Array.from({length: 32}, (_, i) => beatTone('s' + i, i + '/2', '3/8', e12([0, 7, 12, 7, 3, 10, 15, 10][i % 8]), .1)),
    ...[0, 4, 8, 12].map((b, i) => beatTone('pad' + i, b + '/1', '4/1', e12([0, -4, -7, -2][i]), .07)),
    ...Array.from({length: 16}, (_, i) => beatTone('h' + i, i + '/1', '1/4', 6000, .05))];
  out.push(piece('studio-04-variable-tempo', 'Accelerando 80→140 BPM then a step to 100: tempo-synced pluck delay, global-LFO pad and sample-and-hold blips follow the tempo map, including after a seek.',
    music.createPitchContourProject({context: c12, tempoMap, events: ev4}),
    [inst('xss.pluck-short', 'seq'), inst('xss.pad-vowel', 'pad'), inst('xss.fx-sh-blips', 'blips')],
    {pad: id => id.startsWith('pad'), blips: id => id.startsWith('h')}));
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = resolve(process.argv[2] ?? 'dist/xensound-studio-projects');
  await mkdir(output, {recursive: true});
  const list = studioProjects();
  for (const p of list) await writeFile(resolve(output, p.name + '.json'), p.wire);
  await writeFile(resolve(output, 'manifest.json'), JSON.stringify(list.map(({wire, ...rest}) => rest), null, 2) + '\n');
  console.log('Validated and wrote ' + list.length + ' XenSound Studio projects to ' + output);
}
