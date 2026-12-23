// Overload reports and the load meter in words (XenSound Stage 1, 1.4).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createOverloadLog, overloadSummary, describeOverload, loadSummary, loadTrouble} from '../src/playback-health.mjs';
import {forecastWarning} from '../src/playback-health.mjs';

test('the overload log counts every entry and keeps a bounded report', () => {
  const log = createOverloadLog({limit: 2});
  assert.equal(overloadSummary(log.counts()), null, 'nothing to report');
  log.add({kind: 'skipped', voiceId: 'a'}); log.add({kind: 'stolen', voiceId: 'b'}); log.add({kind: 'skipped', voiceId: 'c'});
  assert.deepEqual(log.counts(), {skipped: 2, stolen: 1});
  assert.equal(log.entries().length, 2);
  assert.match(overloadSummary(log.counts()), /^Audio overload: 2 notes skipped, 1 releasing note ended early .*More > Playback profile/);
  log.clear();
  assert.deepEqual(log.counts(), {skipped: 0, stolen: 0});
});

test('report lines name the note by its start, the limit it met, or a metronome click', () => {
  const start = id => ({e7: 58.4131}[id] ?? null);
  assert.equal(describeOverload({kind: 'skipped', voiceId: 'e7', limit: 'budget', budget: 384}, start), 'Note at 58.41 s: skipped (audio budget 384 OVE)');
  assert.equal(describeOverload({kind: 'skipped', voiceId: 'e7', limit: 'voices', maxVoices: 512}, start), 'Note at 58.41 s: skipped (voice limit 512)');
  assert.equal(describeOverload({kind: 'stolen', voiceId: 'e7'}, start), 'Note at 58.41 s: release ended early to make room');
  assert.equal(describeOverload({kind: 'skipped', voiceId: 'gone', limit: 'budget', budget: 512}, start), 'Note gone: skipped (audio budget 512 OVE)');
  assert.match(describeOverload({kind: 'skipped', voiceId: '_metronome:g1:3', limit: 'budget', budget: 512}, start), /^Click: skipped/);
});

test('the load meter in words; trouble means dropouts the browser counted', () => {
  assert.equal(loadSummary({supported: true, underrunsPerMinute: null, clockRatio: null, seconds: 0}), 'Audio load: measuring…');
  assert.equal(loadSummary({supported: true, underrunsPerMinute: 0, clockRatio: 1.0004, seconds: 5}), 'Audio load: no dropouts, audio clock 1.00× real time.');
  assert.match(loadSummary({supported: true, underrunsPerMinute: 12.4, clockRatio: 0.93, seconds: 5}), /^Audio load: 12 dropouts per minute, audio clock 0.93× real time\. A safer profile/);
  assert.match(loadSummary({supported: false, underrunsPerMinute: null, clockRatio: 1, seconds: 5}), /does not report dropouts/);
  assert.equal(loadTrouble({supported: true, underrunsPerMinute: 3, clockRatio: 1}), true);
  assert.equal(loadTrouble({supported: true, underrunsPerMinute: 0, clockRatio: 0.9}), false);
  assert.equal(loadTrouble({supported: false, underrunsPerMinute: null, clockRatio: 0.9}), false);
});

test('the warning before Play says what the overload policy will do', () => {
  const forecast = {exceeds: true, budget: 512, over: {at: 2, ove: 600, rackShare: 0.5, activeVoices: 20}, peak: {at: 3, ove: 700}};
  assert.match(forecastWarning({...forecast, policy: 'stop'}), /^Audio budget: playback is predicted to stop at 2 s, needing 600 of 512 OVE/);
  assert.match(forecastWarning(forecast), /predicted to stop/, 'no policy: the default, stop');
  assert.match(forecastWarning({...forecast, policy: 'steal-releases'}, 1), /^Audio budget: notes are predicted to be skipped or cut short from 3 s, needing 600 of 512 OVE \(effects racks 50%, 20 voices\)/);
});
