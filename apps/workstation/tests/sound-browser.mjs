import {editCommand} from './reveal-helper.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPitchDocument, encodePitchDocument} from '../pitch-document.mjs';
import {createPitchContourProject, createSecondsEvent} from '../../../packages/xen-music/index.mjs';
import {instantiate} from '../../../packages/xen-audio/instruments.mjs';
import {bankEntry, generateReferenceTone, generatedManifest, pcmBytes} from '../../../packages/xen-audio/synthesis.mjs';
import {emptySound} from '../sound-document.mjs';

const source = createPitchContourProject({events: [
  createSecondsEvent({id: 'note', start: 0, duration: .3, amplitude: .14, pitchCurve: [{offsetSeconds: 0, pitch: 9400}]})
]});
const bare = encodePitchDocument(createPitchDocument({project: source}));

export async function verifySoundUI(browser, url) {
  const page = await browser.newPage({viewport: {width: 360, height: 840}, acceptDownloads: true});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => void dialog.accept());
  try {
    await page.goto(url);
    await page.locator('#status').filter({hasText: 'Ready.'}).waitFor();
    const load = async wire => {
      await page.locator('#file').setInputFiles({name: 'sound.json', mimeType: 'application/json', buffer: Buffer.from(wire)});
      await page.locator('#status').filter({hasText: 'Project loaded.'}).waitFor();
    };
    // On narrow screens the open Instrument panel is a full-height sheet over the toolbar: close it to
    // reach Save, then restore it.
    const save = async () => {
      const open = await page.locator('#sound-picker').evaluate(node => node.open);
      if (open) await page.locator('#sound-picker').evaluate(node => { node.open = false; });
      const download = page.waitForEvent('download');
      await page.locator('#save').click();
      const saved = JSON.parse(await readFile(await (await download).path(), 'utf8'));
      if (open) await page.locator('#sound-picker').evaluate(node => { node.open = true; });
      return saved;
    };
    const outside = async locator => {
      const open = await page.locator('#sound-picker').evaluate(node => node.open);
      if (open) await page.locator('#sound-picker').evaluate(node => { node.open = false; });
      await locator.click();
      if (open) await page.locator('#sound-picker').evaluate(node => { node.open = true; });
    };
    await load(bare);
    await editCommand(page,'select-all');
    await page.locator('#sound-picker > summary').click();
    await page.locator('#sound-choice').selectOption('preset:xs.additive-harmonic');
    await page.locator('#sound-apply').click();
    await page.locator('#sound-assignment').filter({hasText: 'Harmonic partials'}).waitFor();
    const assigned = await save();
    assert.deepEqual(assigned.music, JSON.parse(bare).music);
    assert.equal(assigned.sound.events.note.instrument, 'i1');
    await outside(page.locator('#undo'));
    assert.ok(!(await save()).sound);
    await outside(page.locator('#redo'));
    assert.deepEqual((await save()).sound, assigned.sound);

    await page.locator('#sound-level').fill('-3');
    await page.locator('#sound-level-form button').click();
    assert.ok((await save()).sound.instruments.i1.values['output.level'] < assigned.sound.instruments.i1.values['output.level']);
    // Buses, mixer and expression live in the Instrument panel's Mix tab (open by default there).
    await page.locator('#instrument-tab-mix').click();
    await page.getByText('Spectrum and partials', {exact: true}).click();
    await page.getByText('Theory · partials', {exact: false}).waitFor();
    await page.getByRole('button', {name: 'Plot dissonance'}).click();
    await page.getByText(/Model:.*Sethares/).waitFor();
    await page.getByRole('button', {name: 'Measure spectrum'}).click();
    await page.getByText('Measured (rendered offline)', {exact: false}).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, '360 px workstation layout');

    await page.locator('#sound-expression > summary').click();
    await page.getByRole('button', {name: 'Apply lane'}).click();
    assert.equal((await save()).sound.events.note.expression.automation['amp.level'].timeBase, 'event');

    const tone = generateReferenceTone({seconds: 1});
    const manifest = await generatedManifest('xs.locate-test', tone, 'Missing sample fixture');
    const reference = bankEntry('xs.sample-reference').preset;
    const sample = instantiate({definition: reference.definition, values: {...reference.values,
      'sample.zones': [{assetId: manifest.assetId, referenceHz: 220, loHz: 15, hiHz: 16000, loDynamic: 0, hiDynamic: 1, gainDb: 0, loop: null}]
    }}, {instanceId: 'sample'});
    const missing = {...emptySound(), instruments: {sample}, assets: {[manifest.assetId]: manifest}, events: {note: {instrument: 'sample'}}};
    await load(encodePitchDocument(createPitchDocument({project: source, sound: missing})));
    await page.locator('#sound-loss').waitFor();
    assert.deepEqual((await save()).sound.events, missing.events);
    await page.locator('#sound-asset-file').setInputFiles({name: 'tone.f32', mimeType: 'application/octet-stream', buffer: Buffer.from(pcmBytes(tone.data))});
    await page.locator('#sound-loss').waitFor({state: 'hidden'});
    await outside(page.locator('#play'));
    await page.locator('#playback-status').filter({hasText: 'Playback finished.'}).waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

export async function verifySoundPCM(browser, url) {
  const page = await browser.newPage();
  try {
    await page.goto(url);
    const result = await page.evaluate(async () => {
      const {createXenAudioEngine} = await import('/packages/xen-audio/index.mjs');
      const {createOfflineRender} = await import('/packages/xen-audio/offline.mjs');
      const offline = async (_, seconds, {clock, ...engineOptions} = {}) => {
        const r = await createOfflineRender({seconds, channels: 1, clock, engineOptions});
        return {engine: r.engine, async render() { return (await r.render()).channels[0]; }};
      };
      const {instantiate, getPreset} = await import('/packages/xen-audio/instruments.mjs');
      const {bankEntry} = await import('/packages/xen-audio/synthesis.mjs');
      const {createXenTransport} = await import('/packages/xen-transport/index.mjs');
      const {createNote, createProject, toAudioEvents} = await import('/packages/xen-music/index.mjs');
      const {soundPlayback} = await import('/apps/workstation/sound-playback.mjs');
      const {emptySound} = await import('/apps/workstation/sound-document.mjs');
      const {validateMix} = await import('/packages/xen-audio/synthesis.mjs');
      const sine = instantiate(getPreset('xs.reference-sine'), {instanceId: 'sine'});
      const pad = instantiate(bankEntry('xs.soft-sine').preset, {instanceId: 'pad'});
      const note = (id, start = 0) => createNote({id, start, duration: .18, pitch: 1200 * Math.log2(220), amplitude: .12});
      const project = createProject([note('pad'), note('plain', .01)]);
      const sound = {...emptySound(), instruments: {pad}, events: {pad: {instrument: 'pad'}}};
      const run = (engine, sound) => createXenTransport({audio: engine,
        prepareRun: soundPlayback(engine, () => ({sound, project: {tempoMap: null}})),
        setTimer: () => 1, clearTimer() {}, onChange: info => { if (info.error) console.error(info.error.message); }});
      const mixed = await offline(createXenAudioEngine, .8);
      if (!await run(mixed.engine, sound).play(project)) throw Error('Mixed transport did not start.');
      const direct = await offline(createXenAudioEngine, .8);
      const directEvents = toAudioEvents(project, {audioStartSeconds: .05});
      const [voice, plain] = directEvents;
      await direct.engine.prepareInstruments([pad]);   // a hybrid patch: worklets load before scheduling
      direct.engine.scheduleFrequencyVoices([plain], {groupId: 'plain'});
      direct.engine.scheduleInstrumentVoices([{...voice, instrument: pad, dynamic: voice.gain}], {groupId: 'pad'});
      const mixedPCM = await mixed.render(), directPCM = await direct.render();
      const identical = mixedPCM.every((value, index) => value === directPCM[index]);

      const compressor = {type: 'compressor', threshold: 0, ratio: 1};
      async function busRender(compressed) {
        const fixture = await offline(createXenAudioEngine, .45);
        const route = compressed ? {sine: 'compressed'} : {};
        const spec = {...emptySound(), defaultInstrument: 'sine', instruments: {sine}, routing: route,
          mix: validateMix({buses: [{busId: 'compressed', inserts: [compressor]}]})};
        if (!await run(fixture.engine, spec).play(createProject([note('note')]))) throw Error('Mixer transport did not start.');
        return fixture.render();
      }
      const dry = await busRender(false), wet = await busRender(true);
      const first = pcm => pcm.findIndex(value => Math.abs(value) > 1e-5);
      const alignment = first(dry) - first(wet);

      let stopClock = 0;
      const feedback = await offline(createXenAudioEngine, 1, {clock: () => stopClock});
      const stopSound = {...emptySound(), defaultInstrument: 'sine', instruments: {sine}, routing: {sine: 'echo'},
        mix: validateMix({buses: [{busId: 'echo', inserts: [{type: 'delay', time: .1, feedback: .8, mix: 1}]}]})};
      const stopped = run(feedback.engine, stopSound);
      if (!await stopped.play(createProject([note('note')]))) throw Error('Tail transport did not start.');
      stopClock = .32;
      stopped.stop();
      const echo = await feedback.render(), postStop = echo.subarray(Math.ceil(.4 * 48000));
      const tailBeforeStop = echo.subarray(14400, 15360).some(value => Math.abs(value) > 1e-5);
      const tailAfterStop = postStop.some(value => Math.abs(value) > 1e-7);

      const limit = await offline(createXenAudioEngine, .4, {budget: 2});
      const release = limit.engine.reserveAudioCost(1);
      let refusal;
      try {
        limit.engine.scheduleVoiceWindow([plain], [{...voice, instrument: sine, dynamic: .12}], {groupId: 'limit'});
      } catch (error) { refusal = error.message; }
      const activeAfterRefusal = limit.engine.getStatus().activeVoices;
      release();
      return {identical, alignment, tailBeforeStop, tailAfterStop, refusal, activeAfterRefusal};
    });
    assert.equal(result.identical, true, 'mixed transport PCM equals direct scheduling');
    assert.ok(Math.abs(result.alignment) <= 1, 'compressor and compensated dry path within one sample: ' + result.alignment);
    assert.equal(result.tailBeforeStop, true, 'delay still audible after note release');
    assert.equal(result.tailAfterStop, false, 'Stop cuts delay tails');
    assert.match(result.refusal, /needs 3 OVE/);
    assert.equal(result.activeAfterRefusal, 0, 'refusal leaves entire mixed window unallocated');
    console.log('XenSound workstation PCM ' + browser.browserType().name() + ' ' + JSON.stringify(result));
  } finally { await page.close(); }
}

export async function verifySoundProjectSet(browser, url, directory = 'dist/xensound-test-projects') {
  const entries = JSON.parse(await readFile(resolve(directory, 'manifest.json'), 'utf8'));
  const projects = await Promise.all(entries.map(async ({name}) =>
    ({name, wire: await readFile(resolve(directory, name + '.json'), 'utf8')})));
  const page = await browser.newPage();
  try {
    await page.goto(url);
    const checks = await page.evaluate(async projects => {
      const {createXenAudioEngine} = await import('/packages/xen-audio/index.mjs');
      const {createOfflineRender} = await import('/packages/xen-audio/offline.mjs');
      const offline = async (_, seconds, {clock, ...engineOptions} = {}) => {
        const r = await createOfflineRender({seconds, channels: 1, clock, engineOptions});
        return {engine: r.engine, async render() { return (await r.render()).channels[0]; }};
      };
      const peak = (pcm, a = 0, b = pcm.length / 48000) => {
        let p = 0;
        for (let i = Math.floor(a * 48000); i < Math.min(pcm.length, Math.floor(b * 48000)); i++) p = Math.max(p, Math.abs(pcm[i]));
        return p;
      };
      const {createXenTransport} = await import('/packages/xen-transport/index.mjs');
      const {realizePitchContourProject} = await import('/packages/xen-music/index.mjs');
      const {soundPlayback} = await import('/apps/workstation/sound-playback.mjs');
      const {decodePitchDocument} = await import('/apps/workstation/pitch-document.mjs');
      const checks = [];
      for (const {name, wire} of projects) {
        const doc = decodePitchDocument(wire);
        const project = realizePitchContourProject(doc.project);
        let clock = 0, failure, tick;
        const fixture = await offline(createXenAudioEngine, 1.25, {budget: 512, clock: () => clock});
        const transport = createXenTransport({audio: fixture.engine,
          prepareRun: soundPlayback(fixture.engine, () => doc), lookaheadSeconds: .3,
          onChange: info => { if (info.error) failure = info.error.message; },
          setTimer: fn => { tick = fn; return 1; }, clearTimer: () => { tick = null; }});
        if (!await transport.play(project)) throw Error(name + ': ' + (failure ?? 'playback refused'));
        for (let step = 1; step <= 10; step++) {
          clock = step / 10;
          tick?.();
        }
        const pcm = await fixture.render();
        const measured = peak(pcm);
        if (failure || measured <= 1e-5 || measured > Math.fround(.95)) {
          throw Error(name + ': ' + (failure ?? ('unexpected PCM peak ' + measured)));
        }
        checks.push({name, peak: measured, scheduled: transport.snapshot().statistics.scheduled});
        transport.dispose();
      }
      return checks;
    }, projects);
    assert.ok(checks.every(check => check.scheduled > 0));
    console.log('XenSound project renders ' + browser.browserType().name() + ' ' + JSON.stringify(checks));
  } finally { await page.close(); }
}
