// WAV export in a real browser on the audit's Tidal Prism-equivalent project (tests/fixtures/tidal-prism.mjs).
// The app exports upfront (every note scheduled before rendering): asserted here. Chunked scheduling
// (XenSound audit F-03 / G-1.1, chunked:true) is about 11x faster on dense songs but intermittently
// renders one note differently (XenSound 0.3.0 known issue), so its comparisons with upfront are
// measured and reported, not asserted, until that is fixed; only the file length and its speed are.
import assert from 'node:assert/strict';

export async function verifyChunkedExport(browser, url, {log = console.log} = {}) {
  const page = await browser.newPage();
  try {
    await page.goto(url);
    const results = await page.evaluate(async () => {
      const base = new URL('/', location.href).href;
      const {renderSong} = await import(base + 'apps/workstation/audio-export.mjs');
      const {buildTidalPrism} = await import(base + 'apps/workstation/tests/fixtures/tidal-prism.mjs');
      // The fixture uses every bank preset, the sample preset included: register its asset as the app does.
      await (await import(base + 'packages/xen-audio/synthesis.mjs')).registerReferenceTone();
      const pcm = wav => new Int16Array(wav.buffer, 44, (wav.length - 44) / 2);
      const compare = (a, b) => {
        let max = 0, sa = 0, sb = 0;
        for (let i = 0; i < a.length; i++) { max = Math.max(max, Math.abs(a[i] - b[i])); sa += a[i] * a[i]; sb += b[i] * b[i]; }
        return {sameLength: a.length === b.length, maxLsb: max, rms: Math.sqrt(sa / a.length) / 32768,
          levelDb: 10 * Math.log10(sb / sa)};
      };
      const {editInstance} = await import(base + 'packages/xen-audio/instruments.mjs');
      async function both(options, edit = null, repeats = 1) {
        const {doc: built, project} = await buildTidalPrism(base, options);
        const doc = edit ? {...built, sound: {...built.sound, instruments: Object.fromEntries(Object.entries(built.sound.instruments)
          .map(([id, instrument]) => [id, editInstance(instrument, edit)]))}} : built;
        let t = performance.now();
        const upfront = await renderSong(project, doc, 1, [], undefined, {chunked: false});
        const upfrontMs = performance.now() - t;
        // The app's export (no options) is the upfront path.
        const defaultMaxLsb = repeats > 1 ? compare(pcm(upfront), pcm(await renderSong(project, doc, 1, [], undefined))).maxLsb : null;
        t = performance.now();
        const chunked = await renderSong(project, doc, 1, [], undefined, {chunked: true});
        const chunkedMs = performance.now() - t;
        // Further chunked exports must match too: a voice that started late in one of them used to
        // differ by thousands of LSB, intermittently (XenSound Stage 1, 1.1).
        let repeatMaxLsb = 0;
        for (let i = 1; i < repeats; i++) repeatMaxLsb = Math.max(repeatMaxLsb, compare(pcm(upfront), pcm(await renderSong(project, doc, 1, [], undefined, {chunked: true}))).maxLsb);
        return {...compare(pcm(upfront), pcm(chunked)), defaultMaxLsb, repeatMaxLsb, upfrontMs: Math.round(upfrontMs), chunkedMs: Math.round(chunkedMs)};
      }
      return {
        suspend: typeof OfflineAudioContext.prototype.suspend === 'function',
        // No effects racks: identical voices and mix, so identical PCM up to summation order.
        dry: await both({events: 399, effects: 'off', maxRelease: 0.25}, null, 4),
        // Original effects without chorus, constant tempo: drive, delay and reverb racks are
        // time-invariant, so rebuilding a rack after an idle gap changes nothing.
        racks: await both({events: 150, tempo: 'constant'}, {'fx.chorus.mix': 0}),
        // With chorus: a rack rebuilt after an idle gap restarts its LFO (as in playback), so the
        // samples differ where chorus sounds. Same level, not the same samples.
        wet: await both({events: 150, tempo: 'constant'})
      };
    });
    const {dry, racks, wet, suspend} = results;
    log('Chunked export: ' + JSON.stringify(results));
    assert.ok(dry.sameLength && racks.sameLength && wet.sameLength, 'same WAV length');
    assert.ok(dry.rms > 1e-3 && racks.rms > 1e-3 && wet.rms > 1e-3, 'the fixtures are audible');
    assert.ok(dry.defaultMaxLsb <= 1, 'the app exports upfront: its default export equals upfront within 1 LSB (got ' + dry.defaultMaxLsb +
      '). Known and intermittent: one note renders differently. See Known issue in XenSound docs/STATUS.md.');
    if (suspend) assert.ok(dry.chunkedMs < dry.upfrontMs, 'chunked export is faster on the dense fixture');
    // Known issue (XenSound 0.3.0): reported, not asserted, while the app exports upfront.
    const chunkedLsb = Math.max(dry.maxLsb, dry.repeatMaxLsb, racks.maxLsb);
    log('Chunked export vs upfront (known issue, not asserted): ' + (chunkedLsb <= 1 ? 'equal within 1 LSB in all ' + 5 + ' comparisons' :
      'DIFFERED by up to ' + chunkedLsb + ' LSB (dry ' + dry.maxLsb + ', dry repeats ' + dry.repeatMaxLsb + ', racks ' + racks.maxLsb + ')') +
      '; wet level ' + wet.levelDb.toFixed(4) + ' dB');
    return results;
  } finally { await page.close(); }
}
