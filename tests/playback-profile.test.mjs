// Playback profile settings (XenSound audit G-3.3): persistence in this browser and what applying a
// profile does to the engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlaybackProfiles, savedProfile, saveProfile, profileSummary, LIVE_PROFILES, PROFILE_KEY} from '../src/playback-profile.mjs';

const memory = () => { const m = new Map(); return {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), map: m}; };
const engine = () => { const e = {budget: 512, policy: 'stop', hint: 'interactive',
  setBudget(v) { e.budget = v; }, setOverloadPolicy(p) { e.policy = p; }, setLatencyHint(h) { const c = h !== e.hint; e.hint = h; return c; }}; return e; };

test('the profile persists per browser; unknown or missing values mean Standard', () => {
  const storage = memory();
  assert.equal(savedProfile(storage), 'standard');
  assert.ok(saveProfile(storage, 'balanced'));
  assert.equal(savedProfile(storage), 'balanced');
  storage.setItem(PROFILE_KEY, 'turbo');
  assert.equal(savedProfile(storage), 'standard');
  assert.throws(() => saveProfile(storage, 'offline'), RangeError, 'Offline is for exports only');
  assert.equal(savedProfile({getItem() { throw new Error('blocked'); }}), 'standard');
  assert.ok(!LIVE_PROFILES.includes('offline'));
});

test('Standard leaves the engine at its defaults; a calibrated profile sizes the budget and is saved', async () => {
  const storage = memory(), audio = engine();
  let calibration = null;
  const profiles = createPlaybackProfiles({audio, storage, load: () => calibration,
    calibrate: async () => { calibration = {capacityOVE: 1228.8, date: '2026-12-14T02:35:45Z'}; return calibration; }});
  profiles.apply();
  assert.deepEqual([audio.budget, audio.policy, audio.hint], [512, 'stop', 'interactive']);
  profiles.apply('balanced');
  assert.equal(audio.budget, 512, 'not calibrated yet: standard budget');
  assert.match(profiles.summary(), /Not calibrated/);
  await profiles.calibrate();
  assert.deepEqual([audio.budget, audio.hint], [922, 'balanced']);
  assert.equal(profiles.summary(), 'Budget 922 OVE, from this device\'s measured 1229 OVE (2026-12-14), balanced latency, stops over budget.');
  assert.equal(storage.map.get(PROFILE_KEY), 'balanced');
  assert.equal(createPlaybackProfiles({audio: engine(), storage}).current(), 'balanced', 'restored on the next load');
});

test('summary names a non-stop overload policy', () => {
  assert.match(profileSummary({budget: 614, latencyHint: 'playback', overloadPolicy: 'steal-releases', calibrated: false, note: null}, null), /steal-releases over budget/);
});
