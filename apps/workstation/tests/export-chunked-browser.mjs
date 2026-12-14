// Chunked WAV export (XenSound audit 2026-12-13, F-03 / G-1.1) in a real browser: renderSong with
// chunked scheduling writes the same file as scheduling every note before rendering, and is faster on
// a dense song. Fixture: the audit's Tidal Prism-equivalent project (tests/fixtures/tidal-prism.mjs).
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
        t = performance.now();
        const chunked = await renderSong(project, doc, 1, [], undefined);
        const chunkedMs = performance.now() - t;
        // Further chunked exports must match too: a voice that started late in one of them used to
        // differ by thousands of LSB, intermittently (XenSound Stage 1, 1.1).
        let repeatMaxLsb = 0;
        for (let i = 1; i < repeats; i++) repeatMaxLsb = Math.max(repeatMaxLsb, compare(pcm(upfront), pcm(await renderSong(project, doc, 1, [], undefined))).maxLsb);
        return {...compare(pcm(upfront), pcm(chunked)), repeatMaxLsb, upfrontMs: Math.round(upfrontMs), chunkedMs: Math.round(chunkedMs)};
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
    assert.ok(racks.rms > 1e-3 && racks.maxLsb <= 1, 'export with effects racks: chunked equals upfront within 1 LSB (got ' + racks.maxLsb + ')');
    assert.ok(dry.rms > 1e-3, 'the dry fixture is audible');
    assert.ok(dry.maxLsb <= 1, 'dry export: chunked equals upfront within 1 LSB (got ' + dry.maxLsb + ')');
    assert.ok(dry.repeatMaxLsb <= 1, 'dry export: three more chunked exports equal upfront within 1 LSB (got ' + dry.repeatMaxLsb + ')');
    assert.ok(wet.rms > 1e-3 && Math.abs(wet.levelDb) < 0.1, 'wet export: same level within 0.1 dB (got ' + wet.levelDb + ' dB)');
    if (suspend) assert.ok(dry.chunkedMs < dry.upfrontMs, 'chunked export is faster on the dense fixture');
    return results;
  } finally { await page.close(); }
}
