import {editCommand,openMenu} from './reveal-helper.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createPitchContourProject,createSecondsEvent} from 'xencore/music';
import {createPitchDocument,encodePitchDocument,emptySound} from 'xencore/project';
import {instantiate} from '@nickvuci/xensound/instruments';
import {bankEntry,generateReferenceTone,generatedManifest,pcmBytes} from '@nickvuci/xensound/synthesis';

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
      await openMenu(page);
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
    await openMenu(page);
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
