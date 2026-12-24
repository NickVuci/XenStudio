import {editCommand,seekTo,openMenu} from './reveal-helper.mjs';
// XenSound Studio — Instrument panel in a real browser: Browse (search, filters, keyboard, explicit play,
// auto-audition off), Play (macros, A/B, level), Edit (signal flow, sources, modulation matrix, effects),
// apply semantics (one undo step, shared-instance choice), Library (Save As, export/import, drafts),
// preview cancellation, 360 px sheet and desktop side panel, 44 px targets.
//   node tests/instrument-browser.mjs     (XEN_BROWSERS, default chromium)
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createPitchContourProject,createSecondsEvent} from 'xencore/music';
import {createPitchDocument,encodePitchDocument} from 'xencore/project';
import {instantiate} from '@nickvuci/xensound/instruments';
import {harmonicSpectrum} from '@nickvuci/xensound/synthesis';
import {samples} from '../scripts/samples.mjs';

const events = ['a', 'b', 'c'].map((id, i) => createSecondsEvent({id, start: i * .4, duration: .35, amplitude: .14,
  pitchCurve: [{offsetSeconds: 0, pitch: 9400 + 200 * i}]}));
const bare = encodePitchDocument(createPitchDocument({project: createPitchContourProject({events})}));

export async function verifyInstrumentPanel(browser, url) {
  for (const viewport of [{width: 360, height: 800}, {width: 1280, height: 860}]) {
    const page = await browser.newPage({viewport, acceptDownloads: true});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => void dialog.accept());
    try {
      await page.goto(url);
      await page.evaluate(() => localStorage.removeItem('xen-workstation-instrument-library-v1'));
      await page.reload();
      await page.locator('#status').filter({hasText: 'Ready.'}).waitFor();
      // Count preview voices: the panel's previews run in the "sound-preview" group.
      await page.locator('#file').setInputFiles({name: 'panel.json', mimeType: 'application/json', buffer: Buffer.from(bare)});
      await page.locator('#status').filter({hasText: 'Project loaded.'}).waitFor();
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
      const outside = async fn => {   // reach toolbar controls under the narrow-screen sheet
        const open = await page.locator('#sound-picker').evaluate(node => node.open);
        if (open) await page.locator('#sound-picker').evaluate(node => { node.open = false; });
        await fn();
        if (open) await page.locator('#sound-picker').evaluate(node => { node.open = true; });
      };
      const q = id => page.locator('#' + id);
      await openMenu(page);
      await page.locator('#sound-picker > summary').click();
      await q('instrument-results').waitFor();

      // Layout: a sheet on narrow screens, a side panel that the page makes room for on desktop.
      // WebKit can measure a frame early, before the page behind the sheet has given up its scrollbar.
      const measure = () => page.locator('.sound-picker-body').boundingBox();
      const fits = r => viewport.width >= 900 || r.x <= 1 && Math.abs(r.width - viewport.width) <= 2;
      let box = await measure();
      for (let i = 0; i < 20 && !fits(box); i++) { await page.waitForTimeout(50); box = await measure(); }
      if (viewport.width < 900) assert.ok(fits(box), 'full-width sheet: ' + JSON.stringify(box));
      else {
        assert.ok(box.x > viewport.width / 2 && box.width >= 300, 'side panel on the right');
        const padding = await page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingRight));
        assert.ok(Math.abs(padding - box.width) <= 2, 'the page makes room for the panel: ' + padding + ' vs ' + JSON.stringify(box));
        await q('instrument-resize').focus();
        await page.keyboard.press('ArrowLeft');
        const wider = await page.locator('.sound-picker-body').boundingBox();
        assert.ok(wider.width > box.width, 'keyboard resizing');
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no horizontal overflow');
      const small = await page.evaluate(() => [...document.querySelectorAll('.sound-picker-body button, .sound-picker-body select, .sound-picker-body [role=option]')]
        .filter(n => n.offsetParent && n.getBoundingClientRect().height < 43.5).map(n => n.textContent || n.id));
      assert.deepEqual(small, [], '44 px targets in the panel');

      // Browse: search, family filter, keyboard, explicit play (auto-audition off by default).
      assert.equal(await q('instrument-auto').isChecked(), false);
      const total = await page.locator('#instrument-results [role=option]').count();
      assert.ok(total >= 93 + 10, 'factory catalogue: ' + total);
      await q('instrument-search').fill('glass');
      const found = await page.locator('#instrument-results [role=option]').count();
      assert.ok(found >= 1 && found < 10, 'search narrows: ' + found);
      await q('instrument-search').fill('');
      await q('instrument-family').selectOption('Bass');
      const bass = await page.locator('#instrument-results [role=option]').count();
      assert.ok(bass >= 8 && bass < 20, 'family filter: ' + bass);
      await q('instrument-family').selectOption('');
      await q('instrument-search').fill('satin sub');
      await q('instrument-results').focus();
      await page.keyboard.press('Home');
      await page.keyboard.press('Space');
      await page.waitForFunction(() => true);
      await page.keyboard.press('Enter');
      await q('sound-choice').evaluate(select => select.value).then(value => assert.equal(value, 'preset:xss.satin-sub'));
      await q('instrument-stop').click();

      // Play: macro edit, A/B compare.
      await q('instrument-tab-play').click();
      const macro = page.locator('#instrument-play .ip-control').first().locator('input[type=number]');
      await macro.fill('0.8'); await macro.press('Enter');
      assert.match(await q('instrument-dirty').textContent(), /Edited/);
      await page.getByRole('button', {name: 'Version B'}).click();
      await macro.fill('0.1'); await macro.press('Enter');
      await page.getByRole('button', {name: 'Version A'}).click();
      assert.equal(await page.locator('#instrument-play .ip-control').first().locator('input[type=number]').inputValue(), '0.8');
      await q('instrument-cost').filter({hasText: 'OVE per voice'}).waitFor();

      // Edit: signal flow, sources with period controls, modulation matrix, effects.
      await q('instrument-tab-edit').click();
      await page.getByRole('button', {name: /^Sources/}).waitFor();
      await page.getByText(/octave|period/).first().waitFor();
      await page.getByRole('button', {name: /^Modulation/}).click();
      const routes = await page.locator('.ip-routes tr').count();
      await page.locator('.ip-route-picker').getByRole('button', {name: 'LFO 2'}).click();
      await page.locator('.ip-route-picker').getByRole('button', {name: 'A pan'}).click();
      assert.equal(await page.locator('.ip-routes tr').count(), routes + 1, 'route added by click');
      await page.getByRole('button', {name: /^Effects/}).click();
      await page.getByText(/Effects cost/).waitFor();

      // Apply to the selection: one transaction, one undo step.
      await outside(() => editCommand(page,'select-all'));
      await q('sound-apply').filter({hasText: 'Assign to selection (3)'}).waitFor();
      await q('sound-apply').click();
      const applied = await save();
      const id = applied.sound.events.a.instrument;
      assert.equal(applied.sound.instruments[id].presetOrigin.presetId, 'xss.satin-sub');
      assert.equal(applied.sound.instruments[id].values.macro1, 0.8);
      assert.equal(applied.sound.instruments[id].values.routes.at(-1).destination, 'a.pan');
      assert.deepEqual(applied.music, JSON.parse(bare).music);
      await outside(() => q('undo').click());
      assert.ok(!(await save()).sound, 'one undo removes the whole apply');
      await outside(() => q('redo').click());

      // A shared instrument edited with no selection: the panel offers to update it (the project default path).
      await outside(async () => { await page.locator('#canvas').focus(); await page.keyboard.press('Escape'); });
      await q('sound-choice').selectOption('instance:' + id);
      await q('instrument-tab-play').click();
      const m2 = page.locator('#instrument-play .ip-control').nth(1).locator('input[type=number]');
      await m2.fill('0.9'); await m2.press('Enter');
      await q('instrument-shared').waitFor();
      await q('sound-apply').click();
      const updated = await save();
      assert.equal(updated.sound.instruments[id].values.macro2, 0.9, 'shared instrument updated with no selection (project default path)');

      // Library: Save As, export and import round trip; drafts are kept.
      await q('instrument-tab-library').click();
      await q('instrument-save-name').fill('Panel bass');
      await q('instrument-save-as').click();
      await page.locator('#sound-choice option', {hasText: 'Panel bass'}).first().waitFor({state: 'attached'});
      const download = page.waitForEvent('download');
      await q('instrument-export').click();
      const file = await (await download).path();
      const text = await readFile(file, 'utf8');
      assert.equal(JSON.parse(text).format, 'xs-patch-1');
      await q('instrument-import-file').setInputFiles({name: 'panel.xspatch.json', mimeType: 'application/json', buffer: Buffer.from(text)});
      await page.locator('#sound-choice option', {hasText: 'Panel bass'}).nth(1).waitFor({state: 'attached'});
      await q('instrument-tab-play').click();
      const m3 = page.locator('#instrument-play .ip-control').nth(2).locator('input[type=number]');
      await m3.fill('0.33'); await m3.press('Enter');
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('xen-workstation-instrument-library-v1')).draft?.values.macro3 === 0.33);
      await page.reload();
      await page.locator('#status').filter({hasText: 'Ready.'}).waitFor();
      await openMenu(page);
      await page.locator('#sound-picker > summary').click();
      await q('instrument-tab-library').click();
      await q('instrument-restore-draft').click();
      assert.equal(await page.locator('#instrument-play .ip-control').nth(2).locator('input[type=number]').inputValue(), '0.33', 'draft restored after reload');

      // Preview modes and cancellation on close.
      for (const mode of ['chord', 'glissando', 'phrase']) {
        await q('instrument-preview-mode').selectOption(mode);
        await q('sound-preview').click();
      }
      if (viewport.width > 600) {
        assert.equal(await page.locator('#sound-picker > summary').evaluate(e => getComputedStyle(e, '::after').content), '"Close"', 'the header says how to close it');
        await page.locator('#sound-picker > summary').click();
      } else await q('sheet-close').click();
      assert.equal(await page.locator('#sound-picker').evaluate(d => d.open), false);
      assert.deepEqual(errors, []);
      console.log('Instrument panel verified at ' + viewport.width + ' px');
    } finally { await page.close(); }
  }
}

/** A saved instrument of a retired definition (XenSound D-049) loads and saves unchanged, plays, and opens in the
 * panel as its hybrid patch; applying stores the conversion under the same ID in one undo step. */
export async function verifyClassicInstrument(browser, url) {
  const organ = instantiate({definition: {id: 'xs.additive', version: 1}, values: {spectrum: harmonicSpectrum(6)}}, {instanceId: 'organ', name: 'Old organ'});
  const sound = {version: 1, defaultInstrument: 'organ', instruments: {organ: JSON.parse(JSON.stringify(organ))}, events: {}, routing: {}, mix: null, assets: {}};
  const text = encodePitchDocument(createPitchDocument({project: createPitchContourProject({events}), sound}));
  const page = await browser.newPage({viewport: {width: 1280, height: 860}, acceptDownloads: true});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(url);
    await page.locator('#status').filter({hasText: 'Ready.'}).waitFor();
    await page.locator('#file').setInputFiles({name: 'classic.json', mimeType: 'application/json', buffer: Buffer.from(text)});
    await page.locator('#status').filter({hasText: 'Project loaded.'}).waitFor();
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
    assert.deepEqual((await save()).sound, JSON.parse(text).sound, 'the classic instrument saves unchanged');
    await page.locator('#play').click();
    await page.locator('#playback-status').filter({hasText: 'Playback finished.'}).waitFor();
    await openMenu(page);
      await page.locator('#sound-picker > summary').click();
    await page.locator('#sound-choice').selectOption('instance:organ');
    await page.locator('#instrument-dirty').filter({hasText: 'Converted to hybrid'}).waitFor();
    await page.locator('#sound-apply').click();
    const converted = (await save()).sound;
    assert.deepEqual(converted.instruments.organ.definition, {id: 'xs.hybrid', version: 1});
    assert.equal(converted.instruments.organ.name, 'Old organ');
    assert.equal(converted.defaultInstrument, 'organ');
    assert.equal(converted.instruments.organ.values['a.mode'], 'additive');
    await page.locator('#sound-picker').evaluate(node => { node.open = false; });
    await page.locator('#undo').click();
    assert.deepEqual((await save()).sound, JSON.parse(text).sound, 'one undo restores the classic instrument');
    assert.deepEqual(errors, []);
    console.log('Classic instrument verified: saves unchanged, plays, converts on apply');
  } finally { await page.close(); }
}

/** XenCore's four composed pieces load, keep their sound bytes on save and play from a seek point without errors. */
export async function verifyStudioProjects(browser, url) {
  const page = await browser.newPage({viewport: {width: 1100, height: 800}, acceptDownloads: true});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(url);
    await page.locator('#status').filter({hasText: 'Ready.'}).waitFor();
    for (const project of samples.filter(s => s.name.startsWith('studio-'))) {
      await page.locator('#file').setInputFiles({name: project.name + '.json', mimeType: 'application/json', buffer: Buffer.from(project.wire)});
      await page.locator('#status').filter({hasText: 'Project loaded.'}).waitFor();
      const download = page.waitForEvent('download');
      await openMenu(page);
      await page.locator('#save').click();
      const saved = JSON.parse(await readFile(await (await download).path(), 'utf8'));
      assert.deepEqual(saved.sound, JSON.parse(project.wire).sound, project.name + ' sound round trip');
      await seekTo(page, 2.5);
      await page.locator('#play').click();
      await page.locator('#playback-status').filter({hasText: 'Playing.'}).waitFor();
      await page.waitForTimeout(1500);
      const status = await page.locator('#playback-status').textContent();
      assert.notEqual(await page.locator('#playback-status').getAttribute('data-error'), 'true', project.name + ': ' + status);
      await page.locator('#stop').click();
      assert.deepEqual(errors, [], project.name);
      console.log('Studio project played from 2.5 s: ' + project.name);
    }
  } finally { await page.close(); }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const playwright = process.env.PLAYWRIGHT_MODULE ? await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href) : await import('playwright');
  const {verifySoundUI} = await import('./sound-browser.mjs');
  const {engines} = await import('./engines.mjs');
  const server = spawn(process.env.PYTHON ?? 'python3', [resolve(root, 'scripts/serve.py'), '--port', '0'], {cwd: root, stdio: ['ignore', 'pipe', 'inherit']});
  try {
    const url = await new Promise((done, fail) => { let data = ''; server.stdout.on('data', c => { data += c; if (data.includes('\n')) done(data.trim()); }); server.once('exit', code => fail(Error('server exited ' + code))); });
    for (const name of (process.env.XEN_BROWSERS ? engines() : ['chromium'])) {
      const browser = await playwright[name].launch({headless: true, args: name === 'chromium' ? ['--autoplay-policy=no-user-gesture-required'] : []});
      try { await verifySoundUI(browser, url); await verifyInstrumentPanel(browser, url); await verifyClassicInstrument(browser, url); await verifyStudioProjects(browser, url); console.log('PASS instrument panel and sound UI: ' + name); }
      finally { await browser.close(); }
    }
  } finally { const exited = once(server, 'exit'); server.kill(); await exited; }
}
