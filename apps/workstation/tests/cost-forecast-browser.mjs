// Predicted cost before Play (XenSound audit 2026-12-13, G-0.3 / F-08) in a real browser, on the audit's
// Tidal Prism-equivalent project (tests/fixtures/tidal-prism.mjs), through XenStudio's own playback path:
// soundPlayback (prepareRun) + XenCore's transport + XenSound's engine at the app's budget (512 OVE).
//
// The engine runs on an OfflineAudioContext and the transport's 25 ms timer is the audio clock
// (OfflineAudioContext.suspend), so each run is deterministic and schedules exactly as live playback.
//   rejection  1 651 and 399 events: the forecast's first crossing of the budget is within 5% of the
//              engine's rejection ("needs X OVE") and not later; its rack share is reported;
//   order      the forecast reaches onForecast before the first voice is scheduled;
//   bound      budget lifted: the engine's OVE after every scheduling window never exceeds the forecast
//              for that moment, so the predicted peak is >= the observed one.
// Then the app itself: loading the project and pressing Play shows the warning before playback starts,
// and playback then stops where the warning said.
import assert from 'node:assert/strict';

export async function verifyCostForecast(browser, url, {log = console.log, live = false} = {}) {
  const page = await browser.newPage();
  page.setDefaultTimeout(0);
  try {
    await page.goto(url);
    const results = await page.evaluate(async live => {
      const base = new URL('/', location.href).href;
      const {createXenAudioEngine} = await import(base + 'packages/xen-audio/index.mjs');
      const {offlineAdapter} = await import(base + 'packages/xen-audio/offline.mjs');
      const X = await import(base + 'packages/xen-audio/synthesis.mjs');
      const {createXenTransport} = await import(base + 'packages/xen-transport/index.mjs');
      const {soundPlayback, forecastWarning} = await import(base + 'apps/workstation/sound-playback.mjs');
      const {buildTidalPrism} = await import(base + 'apps/workstation/tests/fixtures/tidal-prism.mjs');
      await X.registerReferenceTone();
      const SR = 48000;

      // One run of the fixture through the app's playback path. Returns the forecast, the order of
      // forecast and scheduling, the rejection (if any) and the engine's OVE after every window.
      async function play(options, {budget = 512, seconds = 12, realtime = false} = {}) {
        const {doc, project, stats} = await buildTidalPrism(base, options);
        const ctx = realtime ? new AudioContext({latencyHint: 'interactive', sampleRate: SR}) : new OfflineAudioContext(2, Math.ceil(seconds * SR), SR);
        const audio = createXenAudioEngine({createContext: () => realtime ? ctx : offlineAdapter(ctx), budget});
        const order = [], samples = [], scheduled = [];
        let forecast = null, last = null, attempt = null;
        const schedule = audio.scheduleVoiceWindow;
        // Audio-clock times throughout; `scheduled` keeps the admitted events as the engine saw them.
        const engine = {...audio, scheduleVoiceWindow(frequency, instruments, options) {
          order.push('schedule');
          attempt = audio.currentTime();
          const tokens = schedule(frequency, instruments, options);
          scheduled.push(...frequency, ...instruments);
          samples.push({at: attempt, ove: audio.getStatus().budgetUsed});
          return tokens;
        }};
        // The transport's timer runs on the audio clock: every 25 ms of rendered audio.
        const timers = new Set();
        const setTimer = realtime ? undefined : (fn, ms) => {
          const id = {}; timers.add(id);
          ctx.suspend(ctx.currentTime + ms / 1000).then(() => { if (timers.delete(id)) fn(); ctx.resume(); });
          return id;
        };
        const transport = createXenTransport({audio: engine, groupId: 'transport', onChange: change => { last = change; },
          ...(setTimer ? {setTimer, clearTimer: id => timers.delete(id)} : {}),
          prepareRun: soundPlayback(engine, () => doc, () => {}, undefined, {onForecast: f => { order.push('forecast'); forecast = f; }})});
        const t0 = performance.now();
        await transport.play(project);
        if (realtime) { while (last?.state === 'playing' && performance.now() - t0 < seconds * 1000) await new Promise(r => setTimeout(r, 50)); }
        else await ctx.startRendering();
        const ms = Math.round(performance.now() - t0);
        const error = last?.error?.message ?? null;
        transport.dispose();
        if (realtime) await ctx.close();
        await audio.dispose();
        const needs = error ? Number(/needs ([\d.]+) OVE/.exec(error)?.[1]) : null;
        return {stats, forecast, order: [...new Set(order)], samples, scheduled, error, needs, rejectedAt: error ? attempt : null, ms};
      }
      const summary = ({stats, forecast: f, order, error, needs, rejectedAt, ms}) => ({events: stats.events, seconds: +stats.seconds.toFixed(2),
        needs, engineError: error, rejectedAt: rejectedAt === null ? null : +rejectedAt.toFixed(3),
        predicted: f.over && +f.over.ove.toFixed(2), predictedAt: f.over && +f.over.at.toFixed(3), predictedRackShare: f.over && +f.over.rackShare.toFixed(3),
        predictedRacks: f.over && +f.over.racks.toFixed(2), predictedVoices: f.over && f.over.activeVoices, predictedSections: f.over && f.over.sections,
        error: needs && f.over ? +((f.over.ove - needs) / needs).toFixed(4) : null,
        peak: +f.peak.ove.toFixed(2), peakAt: +f.peak.at.toFixed(3), peakRackShare: +f.peak.rackShare.toFixed(3),
        firstStep: order[0], warning: forecastWarning(f), ms});

      const out = {};
      out.full = summary(await play({events: 1651}));
      out.reduced = summary(await play({events: 399}));
      {
        // Budget lifted: what the engine really holds through the whole song, after every window,
        // against the forecast for that moment (the admitted events on the same audio clock).
        const r = await play({events: 1651}, {budget: 1e6, seconds: 90});
        const {steps} = X.projectCostTimeline(r.scheduled, null, {lookahead: 0.25, steps: true});
        let k = -1;
        const at = t => { while (k + 1 < steps.length && steps[k + 1].at <= t) k++; return k < 0 ? 0 : steps[k].ove; };
        let observed = {ove: 0, at: 0}, worst = -Infinity, worstAt = null;
        for (const s of r.samples) {
          if (s.ove > observed.ove) observed = s;
          const d = s.ove - at(s.at);
          if (d > worst) { worst = d; worstAt = s.at; }
        }
        out.bound = {events: r.stats.events, windows: r.samples.length, finished: r.error === null, engineError: r.error,
          predictedPeak: +r.forecast.peak.ove.toFixed(2), predictedPeakAt: +r.forecast.peak.at.toFixed(3),
          observedPeak: +observed.ove.toFixed(2), observedPeakAt: +observed.at.toFixed(3),
          ratio: +(r.forecast.peak.ove / observed.ove).toFixed(4), worstExcess: +worst.toFixed(4), worstAt, ms: r.ms};
      }
      if (live) out.live = summary(await play({events: 1651}, {realtime: true, seconds: 20}));
      return out;
    }, live);
    log('Cost forecast: ' + JSON.stringify(results));
    for (const key of ['full', 'reduced']) {
      const r = results[key];
      assert.ok(r.needs > 512, key + ': the engine rejects at the app budget (' + r.engineError + ')');
      assert.equal(r.firstStep, 'forecast', key + ': the forecast comes before the first scheduling window');
      assert.ok(r.warning && r.predicted > 512, key + ': the forecast exceeds the budget and warns');
      assert.ok(Math.abs(r.error) <= 0.05, key + ': forecast ' + r.predicted + ' vs engine ' + r.needs + ' OVE (within 5%)');
      assert.ok(r.predictedAt <= r.rejectedAt + 0.05 + 1e-9, key + ': the crossing is not predicted later than the rejection');
    }
    const b = results.bound;
    assert.ok(b.finished, 'budget lifted: the song plays to the end');
    assert.ok(b.worstExcess <= 1e-6, 'the engine never holds more than the forecast (worst excess ' + b.worstExcess + ' OVE at ' + b.worstAt + ' s)');
    assert.ok(b.predictedPeak >= b.observedPeak - 1e-6, 'predicted peak >= observed peak');
    results.app = await verifyAppWarning(browser, url);
    log('Cost forecast in the app: ' + JSON.stringify(results.app));
    results.overload = await verifyAppOverload(browser, url);
    log('Overload report in the app: ' + JSON.stringify(results.overload));
    return results;
  } finally { await page.close(); }
}

// Loads the 1 651-event Tidal Prism project into the app (status 'Project loaded.').
async function loadTidal(page) {
  const wire = await page.evaluate(async () => {
    const base = new URL('/', location.href).href;
    const {buildTidalPrism} = await import(base + 'apps/workstation/tests/fixtures/tidal-prism.mjs');
    const {createPitchDocument, encodePitchDocument} = await import(base + 'apps/workstation/pitch-document.mjs');
    await (await import(base + 'packages/xen-audio/synthesis.mjs')).registerReferenceTone();
    const {createPitchContourProject} = await import(base + 'packages/xen-music/index.mjs');
    const {doc} = await buildTidalPrism(base, {events: 1651});
    const project = createPitchContourProject({tempoMap: doc.project.tempoMap, events: doc.project.events});
    return encodePitchDocument(createPitchDocument({project, sound: doc.sound,
      tracks: doc.tracks.map(t => ({...t, name: 'Track ' + t.id.slice(1)}))}));
  });
  await page.locator('#file').setInputFiles({name: 'tidal.json', mimeType: 'application/json', buffer: Buffer.from(wire)});
  await page.locator('#status').filter({hasText: 'Project loaded.'}).waitFor();
}

// XenSound Stage 1, 1.4: with the Mobile profile (overload policy 'steal-releases', 512 OVE without a
// calibration) the same project keeps playing; the warning before Play says notes will be skipped, the
// status line reports what was skipped or cut short, More > Playback profile lists each note, and the
// load meter is shown.
export async function verifyAppOverload(browser, url) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(120000);
  try {
    await page.goto(url);
    await page.locator('#status').filter({hasText: 'Ready.'}).waitFor();
    await page.evaluate(() => { const s = document.getElementById('profile-choice'); s.value = 'mobile'; s.dispatchEvent(new Event('change')); });
    await loadTidal(page);
    await page.locator('#play').click();
    await page.locator('#status').filter({hasText: 'Audio overload:'}).waitFor();
    await page.waitForFunction(() => /^Audio load: /.test(document.getElementById('playback-load').textContent) &&
      document.getElementById('playback-load').textContent !== 'Audio load: not playing.');
    const shown = await page.evaluate(() => ({status: document.getElementById('status').textContent,
      reportHidden: document.getElementById('overload-report').hidden, summary: document.getElementById('overload-summary').textContent,
      lines: [...document.querySelectorAll('#overload-list li')].slice(0, 3).map(li => li.textContent),
      count: document.querySelectorAll('#overload-list li').length, load: document.getElementById('playback-load').textContent,
      state: document.getElementById('playback-status').textContent}));
    await page.locator('#pause').click();
    assert.match(shown.status, /^Audio overload: \d+ (note|notes|releasing note|releasing notes)/);
    assert.equal(shown.reportHidden, false, 'the report is shown in More > Playback profile');
    assert.ok(shown.count > 0 && shown.lines.every(l => /^(Note at [\d.]+ s|Note \S+|Click): (skipped \((audio budget|voice limit) |release ended early)/.test(l)), JSON.stringify(shown.lines));
    assert.ok(!/^Playback: /.test(shown.state), 'playback was not stopped by the budget: ' + shown.state);
    assert.deepEqual(errors, []);
    return shown;
  } finally { await page.close(); }
}

// The app: load the 1 651-event project, press Play. The warning is shown (visible status and the
// playback status) before playback starts, and playback then stops where it said.
async function verifyAppWarning(browser, url) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(120000);
  try {
    await page.goto(url);
    await page.locator('#status').filter({hasText: 'Ready.'}).waitFor();
    await loadTidal(page);
    // Every playback status in order, with whether any voice had been scheduled yet.
    await page.evaluate(() => {
      window.__statuses = [];
      const node = document.getElementById('playback-status');
      new MutationObserver(() => window.__statuses.push(node.textContent)).observe(node, {childList: true, characterData: true, subtree: true});
    });
    await page.locator('#play').click();
    await page.locator('#status').filter({hasText: 'Audio budget'}).waitFor();
    const shown = await page.locator('#status').textContent();
    await page.waitForFunction(() => window.__statuses.some(s => s.startsWith('Playback: ')));
    const statuses = await page.evaluate(() => window.__statuses);
    const warned = statuses.findIndex(s => s.startsWith('Audio budget')), playing = statuses.indexOf('Playing.');
    const stopped = statuses.find(s => s.startsWith('Playback: '));
    assert.ok(warned >= 0 && playing > warned, 'the warning comes before playback starts: ' + JSON.stringify(statuses));
    // The warning's figure is the engine's rejection, rounded.
    const warnedOVE = Number(/needing (\d+) of 512 OVE \(effects racks \d+%, \d+ voices\)/.exec(shown)?.[1]);
    const needs = Number(/needs ([\d.]+) OVE/.exec(stopped)?.[1]);
    assert.ok(Math.abs(warnedOVE - needs) <= 0.05 * needs, 'warning ' + warnedOVE + ' vs rejection ' + needs + ' OVE');
    assert.deepEqual(errors, []);
    return {shown, statuses};
  } finally { await page.close(); }
}
