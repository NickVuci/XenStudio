import {createXenAudioEngine} from '../../../packages/xen-audio/index.mjs';
import {offlineAdapter} from '../../../packages/xen-audio/offline.mjs';
import {instantiate} from '../../../packages/xen-audio/instruments.mjs';
import {getXensoundPreset} from '../../../packages/xen-audio/synthesis.mjs';
import {createEvent, createProject, toAudioEvents} from '../../../packages/xen-music/index.mjs';

const seconds = 5;
const rate = 48000;
const ceiling = .35;
const targetRms = .035;
const presets = {
  octaves: ['xs.additive-harmonic','xs.additive-bar'],
  just: ['xs.additive-harmonic','xs.additive-odd'],
  '22edo': ['xs.additive-harmonic','xs.additive-10edo']
};
const intervals = {
  octaves: [2**(4/12),2**(7/12)], just: [5/4,3/2], '22edo': [2**(7/22),2**(13/22)]
};
const $ = id => document.getElementById(id);

export function listeningOrder(excerpt, seed) {
  const [first, second] = presets[excerpt];
  return seed % 2 === 0 ? [first, second] : [second, first];
}
function project(excerpt) {
  const [third, fifth] = intervals[excerpt];
  const at = (id, start, duration, notes) => createEvent({id, start, duration, amplitude:.10,
    pitchCurve:notes.map(([offsetSeconds,hz]) => ({offsetSeconds,pitch:1200 * Math.log2(hz)}))});
  return createProject([
    at('low',.05,.5,[[0,120]]),
    at('middle',.7,.65,[[0,240],[.26,240*third],[.56,240*fifth]]),
    at('high',1.48,.45,[[0,480]]),
    at('bass',2.12,1.7,[[0,120]]),
    at('third',2.3,1.2,[[0,240*third]]),
    at('fifth',2.5,1.1,[[0,240*fifth],[.72,480]]),
    at('last',3.32,.56,[[0,480*third]])
  ]);
}

async function render(preset, music) {
  const context = new OfflineAudioContext(1, rate * seconds, rate);
  // The stimuli are deliberately small enough for the native additive backend
  // on all engines. This also permits offline rendering in portable browsers.
  const spec = getXensoundPreset(preset);
  const instrument = instantiate({...spec, values:{...spec.values,runtime:'native'}}, {instanceId:'listening'});
  const errorMessages = [];
  // Level-matched instrument comparisons: render the instrument itself, without the output limiter.
  const audio = createXenAudioEngine({createContext:() => offlineAdapter(context), outputLimiter: false,
    onError: error => errorMessages.push(error.message)});
  try {
    await audio.prepare();
    await audio.prepareInstruments([instrument]);
    audio.scheduleInstrumentVoices(toAudioEvents(music,{audioStartSeconds:.03}).map(event =>
      ({...event, instrument, dynamic:event.gain, seed:event.voiceId})), {groupId:'listening'});
    const buffer = await context.startRendering();
    if (errorMessages.length) throw Error('The audio engine reported an offline rendering failure.');
    return buffer;
  } finally {
    await audio.dispose().catch(() => {});
  }
}

export function matchLevels(clips) {
  const measurements = clips.map(samples => {
    let square = 0, peak = 0;
    for (const sample of samples) {
      square += sample * sample;
      peak = Math.max(peak, Math.abs(sample));
    }
    const rms = Math.sqrt(square / samples.length);
    if (!Number.isFinite(rms) || rms < 1e-7 || !Number.isFinite(peak)) throw Error('A trial excerpt was silent or invalid.');
    return {rms, peak};
  });
  const referenceRms = Math.min(targetRms, ...measurements.map(({rms,peak}) => ceiling * rms / peak));
  return {referenceRms, gain: measurements.map(({rms}) => referenceRms / rms)};
}

export async function prepareListening(excerpt, seed) {
  const music = project(excerpt), order = listeningOrder(excerpt, seed);
  const buffers = await Promise.all(order.map(preset => render(preset, music)));
  const levels = matchLevels(buffers.map(buffer => buffer.getChannelData(0)));
  return {buffers, order, sampleRate:rate, ...levels};
}

export function installListening({beforeListen, onRecord}) {
  const panel = $('test-listening'), message = $('listen-message');
  const playButtons = ['listen-a','listen-b'].map($);
  const dimensions = ['attack','release','clarity','consistency','fit'];
  const ratings = $('listen-ratings');
  const score = side => Object.fromEntries(dimensions.map(key => [key, Number($('listen-' + side + '-' + key).value)]));
  let context, source, sourceGain, trial, heard, generation = 0, saved = false, busy = false;
  for (const side of ['A','B']) {
    const group = document.createElement('fieldset');
    const title = document.createElement('legend');
    title.textContent = side;
    group.append(title);
    for (const key of dimensions) {
      const label = document.createElement('label'), select = document.createElement('select');
      select.id = 'listen-' + side + '-' + key;
      select.append(new Option('Unrated',''), ...[1,2,3,4,5].map(n => new Option(String(n),String(n))));
      label.append(key === 'fit' ? 'Tuning fit' : key[0].toUpperCase() + key.slice(1), select);
      group.append(label);
    }
    ratings.append(group);
  }
  function stop() {
    if (!source) return;
    const node = source;
    source = null;
    node.onended = null;
    node.stop();
    node.disconnect();
    sourceGain?.disconnect();
    sourceGain = null;
  }
  function refresh() {
    playButtons[0].disabled = !trial || saved;
    playButtons[1].disabled = !trial || saved || !heard[0];
    ratings.hidden = !trial || !heard.every(Boolean);
    $('listen-rating-fields').hidden = ratings.hidden;
    $('listen-prepare').disabled = busy || saved;
    $('listen-excerpt').disabled = busy || saved;
    $('listen-mode').disabled = busy || saved;
    $('listen-record').disabled = saved;
  }
  function clear() {
    generation++;
    busy = false;
    stop();
    trial = null;
    saved = false;
    heard = [false,false];
    for (const select of ratings.querySelectorAll('select')) select.value = '';
    $('listen-preference').value = '';
    $('listen-notes').value = '';
    $('listen-reveal').textContent = '';
    message.textContent = '';
    refresh();
  }
  function reveal() {
    $('listen-reveal').textContent = trial.order.map((preset,index) =>
      (index === 0 ? 'A' : 'B') + ' · ' + getXensoundPreset(preset).name).join(' / ');
  }
  $('listen-prepare').addEventListener('click', async () => {
    clear();
    const request = generation, excerpt = $('listen-excerpt').value, mode = $('listen-mode').value;
    const seed = globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
    busy = true;
    refresh();
    message.textContent = 'Rendering and matching both excerpts…';
    try {
      const prepared = await prepareListening(excerpt, seed);
      if (request !== generation) return;
      trial = {...prepared, excerpt, mode, seed};
      if (mode === 'labelled') reveal();
      message.textContent = 'Ready. Play A, then B at the same output volume.';
    } catch {
      if (request === generation) message.textContent = 'The comparison could not be rendered in this browser. Record Blocked if it persists.';
    } finally {
      if (request === generation) { busy = false; refresh(); }
    }
  });
  for (const [index, button] of playButtons.entries()) {
    button.addEventListener('click', async () => {
      if (!trial || saved || (index === 1 && !heard[0])) return;
      const request = generation, current = trial;
      beforeListen();
      stop();
      try {
        context ??= new AudioContext();
        await context.resume();
        if (request !== generation || current !== trial) return;
        stop();
        const node = context.createBufferSource(), volume = context.createGain();
        source = node;
        sourceGain = volume;
        node.buffer = current.buffers[index];
        volume.gain.value = current.gain[index];
        node.connect(volume).connect(context.destination);
        node.onended = () => {
          if (source !== node) return;
          source = null;
          node.disconnect();
          volume.disconnect();
          sourceGain = null;
          heard[index] = true;
          message.textContent = heard.every(Boolean) ? 'Both clips heard. Record your ratings and preference.' : 'A finished. Play B.';
          refresh();
        };
        node.start();
      } catch {
        message.textContent = 'Audio could not start.';
      }
    });
  }
  $('listen-stop').addEventListener('click', stop);
  for (const id of ['listen-mode','listen-excerpt']) $(id).addEventListener('change', clear);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  window.addEventListener('pagehide', stop);
  $('listen-record').addEventListener('click', () => {
    const preference = $('listen-preference').value;
    if (!trial || saved || !heard.every(Boolean)) return;
    const A = score('A'), B = score('B'), notes = $('listen-notes').value.trim();
    if (!preference || !notes || [...Object.values(A),...Object.values(B)].some(n => n < 1)) {
      message.textContent = 'Rate both clips, choose a preference and describe what you heard.';
      return;
    }
    const {buffers: _buffers, ...metadata} = trial;
    onRecord({...metadata, preference, ratings:{A,B}, notes});
    saved = true;
    stop();
    reveal();
    refresh();
    message.textContent = 'Ratings recorded. Use Record outcome to finish the task.';
  });
  return {show(enable){clear();panel.hidden = !enable;}, stop};
}
