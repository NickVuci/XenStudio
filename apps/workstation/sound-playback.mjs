import {beatToSeconds, createConstantTempoMap, secondsToBeat} from '../../packages/xen-rhythm/index.mjs';
import {getDefinition} from '../../packages/xen-audio/instruments.mjs';
import {createMixer, expressionTargets, getSampleAsset, isLegacyDefinition, mixReport, projectCostTimeline, realiseLane} from '../../packages/xen-audio/synthesis.mjs';
import {definitionAvailable, instrumentFor, sampleZones, soundReport} from './sound-document.mjs';

const defaultTempoMap = createConstantTempoMap(120);
const MAX_TAIL_SECONDS = 30;

export function hasProjectAsset(sound, id) {
  const expected = sound.assets[id];
  const actual = getSampleAsset(id)?.manifest;
  return !!actual && actual.sha256 === expected?.sha256 && actual.frames === expected.frames &&
    actual.sampleRate === expected.sampleRate;
}

export function projectSoundReport(sound, ids) {
  return soundReport(sound, ids, {assetAvailable: id => hasProjectAsset(sound, id)});
}

export function playableInstrument(sound, eventId) {
  const assigned = instrumentFor(sound, eventId);
  if (assigned && definitionAvailable(assigned.definition)) return assigned;
  const fallback = sound?.defaultInstrument ? sound.instruments[sound.defaultInstrument] : null;
  return fallback && definitionAvailable(fallback.definition) ? fallback : null;
}

/**
 * Project beat clock for a voice (D-037): piecewise-linear {t: project seconds, b: beats} knots over
 * [from, to], sampled every 0.1 s at most 1024 knots (a constant tempo is exact with any spacing).
 */
export function beatClock(tempoMap, from, to) {
  const span = Math.max(0.1, to - from), n = Math.min(1023, Math.ceil(span / 0.1));
  const t = Array.from({length: n + 1}, (_, i) => from + span * i / n);
  return {t, b: t.map(seconds => secondsToBeat(tempoMap, Math.max(0, seconds)))};
}
const TIMING_HORIZON = 30;   // beat-clock coverage after the release (the longest tail)

function instrumentEvent(event, sound, {start, duration, fromSeconds, tempoMap}) {
  const instrument = playableInstrument(sound, event.voiceId);
  if (!instrument) return event;
  const definition = getDefinition(instrument.definition.id, instrument.definition.version);
  // A retired definition (XenSound D-049) plays on the hybrid engine through XenSound's conversion.
  const hybrid = definition.engine === 'xs-hybrid' || isLegacyDefinition(definition.id);
  const source = sound.events[event.voiceId]?.expression;
  const expression = {};
  if (source) {
    const accepted = expressionTargets(definition), supports = target => accepted.includes(target);
    const automation = Object.entries(source.automation ?? {}).filter(([target]) => supports(target));
    const modulators = source.modulators?.filter(modulator => supports(modulator.target));
    if (automation.length) expression.automation = Object.fromEntries(automation.map(([target, lane]) =>
      [target, realiseLane(lane, {eventOnsetSeconds: start,
        eventOnsetBeat: secondsToBeat(tempoMap, start), beatToSeconds: beat => beatToSeconds(tempoMap, beat)})]));
    if (modulators?.length) expression.modulators = modulators;
  }
  // Engines that restore state on a seek receive the voice's age, project onset and beat clock.
  const timing = hybrid && Number.isFinite(start)
    ? {timing: {age: Math.max(0, fromSeconds - start), projectSeconds: start, beats: beatClock(tempoMap, start, start + (duration ?? 0) + TIMING_HORIZON)}}
    : {};
  return {...event, instrument, dynamic: event.gain, seed: event.voiceId, ...timing,
    busId: sound.routing[instrument.instanceId],
    ...(Object.keys(expression).length ? {expression, expressionElapsed: Math.max(0, fromSeconds - start)} : {})};
}

/** Decorate audio events without editing the musical project or touching the audio context. */
export function resolveSound(audioEvents, sound, {project, fromSeconds = 0, tempoMap = defaultTempoMap} = {}) {
  if (!sound) return {events: audioEvents, report: projectSoundReport(null, [])};
  const musical = new Map(project.events.map(event => [event.id, event]));
  const report = projectSoundReport(sound, audioEvents.map(event => event.voiceId));
  const events = audioEvents.map(event => instrumentEvent(event, sound, {start: musical.get(event.voiceId)?.start,
    duration: musical.get(event.voiceId)?.duration, fromSeconds, tempoMap}));
  return {events, report};
}

/**
 * Predicted OVE for a run before any voice is scheduled (XenSound audit 2026-12-13, G-0.3): XenSound's
 * projectCostTimeline over the resolved events, with the engine's budget and what its mixer reserves.
 * `exceeds` means the engine is predicted to reject a scheduling window; `over` says when and why.
 */
export function costForecast(audio, events, {lookahead = 0.25} = {}) {
  const {budget = null, budgetBreakdown} = audio.getStatus?.() ?? {};
  const forecast = projectCostTimeline(events, null, {lookahead, budget, mixer: budgetBreakdown?.mixer ?? 0});
  return {...forecast, exceeds: forecast.over !== null};
}

const seconds = t => Number(t.toFixed(1)) + ' s';
/** The warning XenStudio shows before Play when a forecast exceeds the budget, or null. */
export function forecastWarning(forecast, fromSeconds = 0) {
  if (!forecast?.exceeds) return null;
  const {over, peak, budget} = forecast, racks = Math.round(100 * over.rackShare);
  return 'Audio budget: playback is predicted to stop at ' + seconds(fromSeconds + over.at) + ', needing ' + Math.round(over.ove) +
    ' of ' + budget + ' OVE (effects racks ' + racks + '%, ' + over.activeVoices + ' voices). Peak ' + Math.round(peak.ove) +
    ' OVE at ' + seconds(fromSeconds + peak.at) + '. Turn off effects or thin the notes there.';
}

export function soundPlayback(audio, getDocument, onReport = () => {}, trackMix, {onForecast = () => {}, lookahead = 0.25} = {}) {
  return async (audioEvents, {project, fromSeconds, musicalEnd, isCurrent, repeatEvents}) => {
    const doc = getDocument();
    const sound = doc.sound;
    if (!sound && !trackMix) return null;
    const tempoMap = doc.project.tempoMap ?? defaultTempoMap;
    const {events, report} = resolveSound(audioEvents, sound, {project, fromSeconds, tempoMap});
    // A seek clips only the first pass. Prepare instruments and routing for the full loop.
    const full = repeatEvents ? resolveSound(repeatEvents, sound, {project, tempoMap}).events : events;
    onReport(report);
    const instruments = [...new Set(full.flatMap(event => event.instrument ? [event.instrument] : []))];
    const requiredAssets = new Set(instruments.flatMap(instrument => sampleZones(instrument).map(zone => zone.assetId)));
    const missing = [...requiredAssets].filter(id => !hasProjectAsset(sound, id));
    if (missing.length) throw new Error('Locate the missing sample assets or use the built-in oscillator for the affected events: ' + missing.join(', '));
    if (!instruments.length && !sound?.mix && !trackMix) return null;

    await audio.prepareInstruments(instruments);
    if (!isCurrent()) return null;
    const releaseCost = sound?.mix ? audio.reserveAudioCost(mixReport(sound.mix).costOVE) : null;
    let mixer;
    try {
      if (sound?.mix) mixer = createMixer(audio, sound.mix, {compensate: true});
      const tails = new Map(instruments.map(instrument => [instrument, audio.getInstrumentInfo(instrument).tailSeconds]));
      let tailSeconds = 0;
      for (const event of events) {
        const tail = event.instrument ? tails.get(event.instrument) : 0.06;
        tailSeconds = Math.max(tailSeconds, event.releaseAudioSeconds + fromSeconds - musicalEnd +
          tail + (mixer?.tailFor(event.busId) ?? 0));
      }
      // Before Play starts any audio: the run's predicted peak against the budget (G-0.3).
      const forecast = costForecast(audio, events, {lookahead});
      onForecast(forecast, {fromSeconds});
      const route = trackMix?.open();
      const owners = new Map();
      if (route) {
        // Click events are appended later by transport and bypass track levels.
        for (const event of full) owners.set(event.voiceId, doc.tracks?.[0]?.id ?? 't1');
        for (const track of doc.tracks ?? []) {
          for (const id of track.events ?? []) owners.set(id, track.id);
        }
      }
      const voiceInput = route && ((id, node) => route.input(owners.get(id), node));
      return {
        events, repeatEvents: full, forecast, tailSeconds: Math.min(tailSeconds, MAX_TAIL_SECONDS), latencySeconds: mixer?.latencySeconds() ?? 0,
        schedule(batch, options) {
          const frequency = [], instrument = [];
          for (const event of batch) (event.instrument ? instrument : frequency).push(event);
          return audio.scheduleVoiceWindow(frequency, instrument, {...options, direct: mixer?.directInput(), voiceInput});
        },
        dispose({fade}) {
          route?.close();
          try { mixer?.dispose({fade}); } finally { releaseCost?.(); }
        }
      };
    } catch (error) {
      try { mixer?.dispose(); } finally { releaseCost?.(); }
      throw error;
    }
  };
}
