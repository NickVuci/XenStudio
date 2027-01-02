import {instrumentFor,addInstrument,setDefaultInstrument,assignInstrument,projectEventIds} from 'xencore/project';
import * as S from '@nickvuci/xensound/instruments';
import * as X from '@nickvuci/xensound/synthesis';
import {definitionAvailable,editInstrument,sampleZones,hasProjectAsset,playableInstrument,projectSoundReport} from '@nickvuci/xensound/project';
import {createSoundEditor} from './sound-editor.mjs';
import {createInstrumentPanel} from './instrument-panel.mjs';

const $ = id => globalThis.document.getElementById(id);
const presets = new Map([...S.BUILTIN_PRESETS, ...X.HYBRID_PRESETS].map(preset => [preset.presetId, preset]));

function uniqueId(sound) {
  let index = 1;
  while (Object.hasOwn(sound?.instruments ?? {}, 'i' + index)) index++;
  return 'i' + index;
}

let generated;
async function generatedSample() {
  if (!generated) generated = X.registerReferenceTone().catch(error => { generated = null; throw error; });
  return generated;
}

async function assetPCM(file, manifest) {
  if (file.size > Math.max(manifest.frames * 8 + 65536, 1024 * 1024))
    throw new RangeError('The file is too large for this asset.');
  const bytes = await file.arrayBuffer();
  if (/\.f32(le)?$/i.test(file.name)) {
    if (bytes.byteLength !== manifest.frames * 4) throw new RangeError('The file has the wrong frame count.');
    const view = new DataView(bytes);
    return Float32Array.from({length: manifest.frames}, (_, i) => view.getFloat32(4 * i, true));
  }
  const context = new OfflineAudioContext(1, 64, manifest.sampleRate);
  const decoded = await context.decodeAudioData(bytes);
  if (decoded.numberOfChannels !== 1) throw new RangeError('The sample must be mono.');
  return decoded.getChannelData(0);
}

export function createSoundControls({audio, document, realized, selection, track = () => null, commit, notice}) {
  let key, loss, assetRevision = 0, storedSound, storedProject;
  const level = $('sound-level'), assetChoice = $('sound-locate-choice');
  const current = () => document().sound;
  const ids = () => [...selection()];
  const defaultInstance = sound => instrumentFor(sound, null);
  const editor = createSoundEditor({audio, document, selection, commit, notice, uniqueId});
  const panel = createInstrumentPanel({audio, document, realized, selection, track, commit, notice, uniqueId, generatedSample});

  function updateCost() { editor.updateCost(); }
  function action(fn) {
    return async event => {
      event?.preventDefault();
      try { await fn(event); } catch (error) { notice('Sound: ' + error.message, true); }
    };
  }

  function pickerInstance() {
    const selected = ids(), sound = current();
    if (!selected.length) return sound?.instruments[track()?.instrument] ?? defaultInstance(sound);
    const instances = new Set(selected.map(id => instrumentFor(sound, id)));
    return instances.size === 1 ? instances.values().next().value : null;
  }

  // The Instrument panel owns the choice, preview and apply; this keeps the assigned instrument's level.
  function syncPicker(sound, selected) {
    panel.sync(sound, selected);
    const instance = pickerInstance();
    const gain = instance?.values['output.level'];
    $('sound-level-form').hidden = !instance || !definitionAvailable(instance.definition) || !Number.isFinite(gain);
    if (!$('sound-level-form').hidden) {
      const reference = presets.get(instance.presetOrigin?.presetId)?.values['output.level'] || 1;
      level.max = String(Math.min(12, 20 * Math.log10(8 / reference)));
      level.value = String(gain > 0 ? Math.max(-12, Number((20 * Math.log10(gain / reference)).toFixed(2))) : -12);
      level.dataset.reference = String(reference);
    }
  }

  function syncLoss(doc) {
    loss = projectSoundReport(doc.sound, projectEventIds(doc.project));
    $('sound-loss').hidden = loss.ok;
    if (loss.ok) return;
    const rows = [
      ...loss.unavailableInstruments.map(item => item.name + ' (' + item.definition + ') unavailable. ' +
        (item.eventIds.length ? 'Affected events: ' + item.eventIds.join(', ') + '. Playback uses the default when available.' : 'No assigned events.')),
      ...loss.missingAssets.map(item => 'Missing sample ' + item.assetId + '. ' +
        (item.eventIds.length ? 'Affected events: ' + item.eventIds.join(', ') + '.' : 'No assigned events.')),
      ...loss.inactiveLanes.map(item => 'Event ' + item.eventId + ': ' + item.target + ' is inactive for its instrument.')
    ];
    $('sound-loss-message').textContent = 'Some sound settings are unavailable.';
    $('sound-loss-details').replaceChildren(...rows.map(message => {
      const row = globalThis.document.createElement('li'); row.textContent = message; return row;
    }));
    const previous = assetChoice.value;
    assetChoice.replaceChildren(...loss.missingAssets.map(item => new Option(item.assetId)));
    if (loss.missingAssets.some(item => item.assetId === previous)) assetChoice.value = previous;
    $('sound-locate-label').hidden = !loss.missingAssets.length;
    const unavailable = [...loss.unavailableInstruments.map(item => item.instanceId), ...loss.missingAssets.flatMap(item => item.instanceIds)];
    $('sound-use-default').hidden = !unavailable.includes(doc.sound.defaultInstrument) &&
      ![...loss.unavailableInstruments, ...loss.missingAssets].some(item => item.eventIds.length);
  }

  function sync({assets = false} = {}) {
    const doc = document(), sound = doc.sound, selected = ids();
    const on = selected.length ? null : track(), nextKey = JSON.stringify([selected, on?.id, on?.name, on?.instrument, on?.events]);
    if (key !== nextKey || storedSound !== sound || storedProject !== doc.project || assets) {
      if (storedSound !== sound) {
        const expected = sound?.assets['xs.reference-tone'];
        if (expected && !hasProjectAsset(sound, expected.assetId)) {
          const version = ++assetRevision;
          void generatedSample().then(() => {
            if (version === assetRevision && current() === sound && hasProjectAsset(sound, expected.assetId)) sync({assets: true});
          }).catch(() => {});
        }
      }
      const pickerChanged = key !== nextKey || storedSound !== sound;
      key = nextKey; storedSound = sound; storedProject = doc.project;
      if (pickerChanged) syncPicker(sound, selected);
      syncLoss(doc);
      editor.sync();
    }
  }

  $('sound-level-form').addEventListener('submit', action(() => {
    const instance = pickerInstance();
    if (!instance || !Number.isFinite(level.valueAsNumber)) return;
    const gain = Number(level.dataset.reference) * 10 ** (level.valueAsNumber / 20);
    commit(sound => editInstrument(sound, instance.instanceId, {'output.level': Math.min(8, gain)}), 'Set level: ' + instance.name);
  }));

  $('sound-use-default').addEventListener('click', action(() => {
    const unavailable = new Set([...loss.unavailableInstruments.map(item => item.instanceId), ...loss.missingAssets.flatMap(item => item.instanceIds)]);
    commit(sound => {
      const affected = projectEventIds(document().project).filter(id => unavailable.has(instrumentFor(sound, id)?.instanceId));
      const next = unavailable.has(sound.defaultInstrument) ? setDefaultInstrument(sound, null) : sound;
      return assignInstrument(next, affected, null);
    }, 'Use default for affected events');
  }));
  $('sound-locate').addEventListener('click', () => $('sound-asset-file').click());
  $('sound-asset-file').addEventListener('change', action(async event => {
    const file = event.target.files[0], id = assetChoice.value;
    event.target.value = '';
    const manifest = current()?.assets[id];
    if (!file || !manifest) return;
    await X.registerSampleAsset(manifest, await assetPCM(file, manifest));
    sync({assets: true}); notice('Sample located: ' + id + '.');
  }));

  $('sound-advanced').addEventListener('toggle', () => editor.sync());
  $('sound-expression').addEventListener('toggle', () => editor.sync());

  /** What a note that is drawn plays with: its own instrument, or that of the track. */
  function drawnWith(sound, eventId, trackInstrument) {
    const assigned = !eventId && trackInstrument ? sound?.instruments[trackInstrument] : null;
    return assigned && definitionAvailable(assigned.definition) ? assigned : playableInstrument(sound, eventId);
  }
  /** Load what a track plays with, so that its first live note is as quick as the others. */
  async function warm(trackInstrument) {
    const sound = current(), instrument = drawnWith(sound, null, trackInstrument);
    if (instrument && sampleZones(instrument).every(zone => hasProjectAsset(sound, zone.assetId))) await audio.prepareInstruments([instrument]);
  }
  function startDraw(hz, eventId, trackInstrument, level = 1) {
    const sound = current(), instrument = drawnWith(sound, eventId, trackInstrument);
    const groupId = 'draw', revision = audio.groupRevision(groupId);
    let voice, target = hz, finishedAt = null, cancelled = false, started, timer;
    const isCurrent = () => !cancelled && audio.groupRevision(groupId) === revision;
    function release() {
      cancelled = true;
      clearTimeout(timer);
      voice?.release();
    }
    // A tap can end before the context resumes or an instrument finishes loading.
    // Give a completed tap a short audible attack. Abort, mute and Stop bypass it.
    function finish() {
      finishedAt ??= performance.now();
      if (!voice || !isCurrent()) return;
      const remaining = 35 - (performance.now() - started);
      if (remaining > 0) timer = setTimeout(release, remaining);
      else release();
    }
    function begin() {
      // Discard stale taps if the browser waited on audio permission.
      if (!isCurrent() || (finishedAt !== null && performance.now() - finishedAt > 120)) return;
      voice = instrument ? audio.startInstrumentVoice(target, instrument, {groupId, dynamic: .10 * level})
        : audio.startVoiceHz(target, {groupId, gain: .10 * level});
      started = performance.now();
      if (finishedAt !== null) finish();
    }
    if (!instrument && audio.getStatus().state === 'running') begin();
    else void (async () => {
      await audio.prepare({retryResume: true});
      if (!isCurrent()) return;
      if (instrument) {
        if (sampleZones(instrument).some(zone => !hasProjectAsset(sound, zone.assetId)))
          throw new Error('Locate the sample asset before auditioning.');
        await audio.prepareInstruments([instrument]);
      }
      begin();
    })().catch(error => { if (isCurrent()) notice('Audition: ' + error.message, true); });
    return {release, finish, retuneHz(next) { target = next; voice?.retuneHz(next); }};
  }
  function stopPreview() { panel.stopPreview(); }
  function setProjectSound({id=null,preset}){
    if(preset)id=uniqueId(current());
    if(!id&&!current())return;
    commit(sound=>{
      if(preset)sound=addInstrument(sound,S.instantiate(preset,{instanceId:id,name:preset.name}));
      return setDefaultInstrument(sound,id);
    },'Set project default instrument');
  }
  return {sync, updateCost, startDraw, warm, stopPreview, setProjectSound, previewTrack: panel.previewTrack, sounds: panel.sounds};
}
