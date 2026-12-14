// Playback profile and device calibration (XenSound audit 2026-12-13, G-3.3 and G-0.5). Both belong to
// this browser, never the musical document: the profile id is kept in localStorage, the calibration by
// XenSound itself (loadCalibration). Standard, XenSound's defaults, is used until the user picks another.
import {PLAYBACK_PROFILES, applyProfile, calibrateDevice, loadCalibration, profileSettings} from '../../packages/xen-audio/synthesis.mjs';

export const PROFILE_KEY = 'xenstudio.playback-profile';
/** The profiles offered for live playback (Offline is for exports). */
export const LIVE_PROFILES = Object.keys(PLAYBACK_PROFILES).filter(id => id !== 'offline');

export function savedProfile(storage) {
  try { const id = storage?.getItem(PROFILE_KEY); return LIVE_PROFILES.includes(id) ? id : 'standard'; } catch { return 'standard'; }
}
export function saveProfile(storage, id) {
  if (!LIVE_PROFILES.includes(id)) throw new RangeError('Unknown playback profile ' + id + '.');
  try { storage?.setItem(PROFILE_KEY, id); return true; } catch { return false; }
}

/** One-line description of the applied settings. */
export function profileSummary(settings, calibration) {
  const parts = ['Budget ' + settings.budget + ' OVE'];
  if (settings.calibrated) parts.push('from this device\'s measured ' + Math.round(calibration.capacityOVE) + ' OVE (' + calibration.date.slice(0, 10) + ')');
  if (settings.latencyHint) parts.push(settings.latencyHint + ' latency');
  parts.push(settings.overloadPolicy === 'stop' ? 'stops over budget' : settings.overloadPolicy + ' over budget');
  return parts.join(', ') + '.' + (settings.note ? ' ' + settings.note : '');
}

/**
 * Profile state for one engine. apply(id) applies and saves a profile; calibrate() measures this
 * device (call it from a user gesture: it opens a muted audio context for a few seconds) and re-applies
 * the current profile with the new capacity.
 */
export function createPlaybackProfiles({audio, storage = globalThis.localStorage, remember = true,
  calibrate = calibrateDevice, load = () => loadCalibration({storage})} = {}) {
  let current = savedProfile(storage), settings = null;
  function apply(id = current) {
    const next = profileSettings(id, load());
    applyProfile(audio, next);
    current = id; settings = next;
    if (remember) saveProfile(storage, id);
    return next;
  }
  return {
    current: () => current,
    settings: () => settings,
    summary: () => settings ? profileSummary(settings, load()) : '',
    apply,
    async calibrate(options = {}) {
      const result = await calibrate({storage, ...options});
      apply(current);
      return result;
    }};
}
