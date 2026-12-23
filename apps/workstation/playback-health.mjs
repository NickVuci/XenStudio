// What playback had to give up and how hard the audio thread is working (XenSound Stage 1, 1.4), in
// words for the status line and the Playback profile panel. Under an overload policy other than
// 'stop' (the Mobile profile), XenSound skips notes or ends releasing notes early instead of stopping
// playback; it reports every one (onOverload), and this module makes sure the user sees them.

/** Overload entries of one run, counted in full and kept up to `limit` for the report. */
export function createOverloadLog({limit = 200} = {}) {
  let skipped = 0, stolen = 0;
  const entries = [];
  return {
    add(entry) {
      if (entry?.kind === 'stolen') stolen++; else skipped++;
      if (entries.length < limit) entries.push(entry);
    },
    clear() { skipped = 0; stolen = 0; entries.length = 0; },
    counts: () => ({skipped, stolen}),
    entries: () => entries.slice()
  };
}

const seconds = t => Number(t.toFixed(2)) + ' s';
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

/** One line for the status bar, or null when nothing was given up. */
export function overloadSummary({skipped, stolen}) {
  if (!skipped && !stolen) return null;
  const parts = [];
  if (skipped) parts.push(plural(skipped, 'note', 'notes') + ' skipped');
  if (stolen) parts.push(plural(stolen, 'releasing note', 'releasing notes') + ' ended early');
  return 'Audio overload: ' + parts.join(', ') + ' to stay within the playback profile. Details in More > Playback profile.';
}

/**
 * One report line. noteStart(voiceId) gives the note's project time in seconds, or null (metronome
 * clicks, notes no longer in the document).
 */
export function describeOverload(entry, noteStart = () => null) {
  const start = noteStart(entry.voiceId);
  // The transport prefixes metronome clicks with 'metronome:' (underscores added on a clash).
  const what = String(entry.voiceId ?? '').includes('metronome:') ? 'Click'
    : start === null ? 'Note ' + entry.voiceId : 'Note at ' + seconds(start);
  if (entry.kind === 'stolen') return what + ': release ended early to make room';
  const limit = entry.limit === 'voices' ? 'voice limit ' + entry.maxVoices : 'audio budget ' + entry.budget + ' OVE';
  return what + ': skipped (' + limit + ')';
}

/** The live load meter (XenSound getStatus().load) in words. */
export function loadSummary(load) {
  if (!load || load.clockRatio === null || load.clockRatio === undefined) return 'Audio load: measuring…';
  const clock = 'audio clock ' + load.clockRatio.toFixed(2) + '× real time';
  if (!load.supported || load.underrunsPerMinute === null) return 'Audio load: ' + clock + ' (this browser does not report dropouts).';
  const n = Math.round(load.underrunsPerMinute);
  return n > 0 ? 'Audio load: ' + plural(n, 'dropout', 'dropouts') + ' per minute, ' + clock + '. A safer profile or calibrating this device may help.'
    : 'Audio load: no dropouts, ' + clock + '.';
}

/** True when the meter shows audible trouble: dropouts the browser counted. */
export const loadTrouble = load => !!load?.supported && load.underrunsPerMinute > 0;

const tenths = t => Number(t.toFixed(1)) + ' s';
/**
 * The warning before Play when XenSound's cost forecast exceeds the budget, or null. With the default
 * policy playback stops there; with an opt-in overload policy (Mobile profile) it keeps playing and
 * notes are skipped or cut short there instead (XenSound G-3.1), every one reported.
 */
export function forecastWarning(forecast, fromSeconds = 0) {
  if (!forecast?.exceeds) return null;
  const {over, peak, budget} = forecast, racks = Math.round(100 * over.rackShare);
  const what = !forecast.policy || forecast.policy === 'stop' ? 'playback is predicted to stop at '
    : 'notes are predicted to be skipped or cut short from ';
  return 'Audio budget: ' + what + tenths(fromSeconds + over.at) + ', needing ' + Math.round(over.ove) +
    ' of ' + budget + ' OVE (effects racks ' + racks + '%, ' + over.activeVoices + ' voices). Peak ' + Math.round(peak.ove) +
    ' OVE at ' + tenths(fromSeconds + peak.at) + '. Turn off effects or thin the notes there.';
}
