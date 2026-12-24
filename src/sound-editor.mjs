import {intervalValueKey} from 'xencore';
import {instrumentFor,makeUnique,setRouting,setMix,setExpression} from 'xencore/project';
import {createXenAudioEngine} from '@nickvuci/xensound/engine';
import * as S from '@nickvuci/xensound/instruments';
import * as X from '@nickvuci/xensound/synthesis';
import {offlineAdapter} from '@nickvuci/xensound/offline';
import {powerSpectrum} from '@nickvuci/xensound/analysis';
import {editInstrument,definitionAvailable} from '@nickvuci/xensound/project';
const SR = 48000;

const $ = id => document.getElementById(id);
const presets = new Map([...S.BUILTIN_PRESETS, ...X.HYBRID_PRESETS].map(preset => [preset.presetId, preset]));
const effectDefaults = {
  eq: {bands: [{kind: 'peaking', hz: 1000, gainDb: 3}]}, delay: {time: .25},
  chorus: {}, reverb: {}, compressor: {}
};

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}
function label(text, control) {
  const node = element('label', text + ' ');
  node.append(control);
  return node;
}
function select(items, value) {
  const node = element('select');
  for (const [id, name] of items) node.add(new Option(name, id));
  if (value !== undefined) node.value = value;
  return node;
}
function options(values) { return values.map(value => [value, value]); }
function input(type, value, properties = {}) {
  return Object.assign(element('input'), {type, value: String(value)}, properties);
}
function number(value, min, max, step = 'any') {
  return input('number', value, {min, max, step, required: true});
}
function multiline(value) { return Object.assign(element('textarea'), {value, rows: 3, spellcheck: false}); }
function button(text, run, type = 'button') {
  const node = element('button', text); node.type = type;
  if (run) node.addEventListener('click', run);
  return node;
}
function details(title, ...nodes) {
  const node = element('details');
  node.append(element('summary', title), ...nodes);
  return node;
}
function textForTarget(target) {
  return {'amp.level': 'Amplitude', 'pitch.offset': 'Pitch offset', 'filter.cutoff': 'Filter cutoff', 'fm.index': 'FM index'}[target];
}
function currentTuning(reference) {
  return {kind: 'keys', keys: reference.members.map(member => intervalValueKey(member.interval)),
    ...(reference.period ? {period: intervalValueKey(reference.period)} : {})};
}
function sameTuning(spectrum, source) {
  if (spectrum.derivation.source.kind === 'keys') return !X.isDerivationStale(spectrum, source);
  // Compare the acoustically relevant exact mapping for older presets that stored an ED or ratio recipe.
  const before = spectrum.partials.map(partial => [partial.ratio, partial.provenance.harmonic]);
  const after = X.rederive(spectrum, source).partials.map(partial => [partial.ratio, partial.provenance.harmonic]);
  return JSON.stringify(before) === JSON.stringify(after);
}
function chart(caption, points, {stems = false} = {}) {
  const box = element('figure'), canvas = Object.assign(element('canvas'), {width: 560, height: 140, className: 'sound-chart'});
  canvas.setAttribute('aria-label', caption);
  box.append(canvas, element('figcaption', caption));
  const ctx = canvas.getContext('2d');
  const xMax = Math.max(1, ...points.map(point => point.x)), yMax = Math.max(1e-12, ...points.map(point => point.y));
  ctx.strokeStyle = getComputedStyle(document.body).color;
  ctx.beginPath();
  points.forEach(({x, y}, index) => {
    const px = 5 + x / xMax * 550, py = 133 - y / yMax * 125;
    if (stems || index === 0) ctx.moveTo(px, stems ? 133 : py);
    ctx.lineTo(px, py);
  });
  ctx.stroke();
  return box;
}

export function createSoundEditor({audio, document: getDocument, selection, commit, notice, uniqueId}) {
  const root = $('sound-editor'), mixRoot = $('sound-mixer'), expressionRoot = $('sound-expression-editor');
  let instanceChoice, lastKey, lastSound, lastContext, lastCost, lastMix, effects = 0, laneTarget = 'amp.level';
  function action(fn) {
    return async event => {
      event.preventDefault();
      try { await fn(); } catch (error) { notice('Sound: ' + error.message, true); }
    };
  }
  function form(text, save, ...fields) {
    const node = element('form');
    node.append(...fields, button(text, null, 'submit'));
    node.addEventListener('submit', action(save));
    return node;
  }
  function edit(instance, changes, name) {
    commit(sound => editInstrument(sound, instance.instanceId, changes, {name}), 'Edit ' + instance.name);
  }
  function updateCost() {
    const output = $('sound-cost');
    if (!$('sound-advanced').open) return;
    const status = audio.getStatus(), mix = getDocument().sound?.mix;
    if (mix !== lastMix) { lastMix = mix; effects = mix ? X.mixReport(mix).costOVE : 0; }
    const text = status.activeVoices + '/' + status.maxVoices + ' voices · ' +
      Number(status.budgetUsed.toFixed(2)) + '/' + status.budget + ' OVE in use · Project effects ' + Number(effects.toFixed(2)) + ' OVE';
    if (lastCost !== text) { output.textContent = text; lastCost = text; }
  }

  // key: 'spectrum' (a classic additive instrument) or a hybrid additive source's 'a.spectrum' / 'b.spectrum'.
  function spectrumEditor(instance, spectrum, references, key = 'spectrum') {
    const box = element('section'), table = element('table'), head = element('tr');
    for (const heading of ['Ratio', 'Amplitude', 'Phase (rad)', 'Decay (s)', 'Source']) head.append(element('th', heading));
    table.append(head);
    const read = spectrum.partials.map((partial, i) => {
      const row = element('tr'), fields = [number(partial.ratio, 1 / 64, 1024), number(partial.amplitude, 0, 1),
        number(partial.phase), number(partial.decay, 0, 60)];
      fields.forEach((field, j) => {
        field.setAttribute('aria-label', head.children[j].textContent + ' of partial ' + (i + 1));
        const cell = element('td'); cell.append(field); row.append(cell);
      });
      row.append(element('td', partial.provenance.text ?? partial.provenance.kind));
      table.append(row);
      return () => {
        const [ratio, amplitude, phase, decay] = fields.map(field => field.valueAsNumber);
        return {ratio, amplitude, phase, decay, provenance: ratio === partial.ratio ? partial.provenance : {kind: 'user'}};
      };
    });
    const scroll = element('div'); scroll.className = 'sound-table'; scroll.append(table);
    box.append(form('Apply partial edits', () => edit(instance, {[key]: {...spectrum, partials: read.map(readRow => readRow())}}), scroll));
    const sources = [['harmonic', 'S1 Harmonic series'], ['odd', 'S2 Odd harmonics'], ['stretched', 'S3 Stretched series'],
      ['mapped', 'S4 Map to tonal reference'], ['tempered', 'S5 Tempered harmonics'], ['optimise', 'S6 Optimise for target intervals'],
      ['bar', 'S7 Free bar'], ['stiff', 'S7 Stiff string']];
    const source = select(sources), count = number(8, 1, 64, 1), pseudo = number(2.1, 1.5, 3), stiffness = number(.0004, 0, .05);
    const reference = select(references.map(ref => [ref.id, ref.id])), targets = input('text', '386.31 701.96');
    const temperament = multiline(JSON.stringify({primes: ['2','3','5'], mapping: [['1','0','0'], ['0','1','4']],
      generators: [X.generatorKey.ratio(2), X.generatorKey.root(5, 1, 1, 4)], label: '¼-comma meantone'}, null, 2));
    const conditional = new Map([
      ['stretched', label('Pseudo-octave', pseudo)], ['stiff', label('Inharmonicity', stiffness)],
      ['mapped', label('Tonal reference', reference)], ['tempered', label('Exact temperament (JSON)', temperament)],
      ['optimise', label('Target intervals in cents', targets)]
    ]);
    const tuning = () => {
      const ref = references.find(entry => entry.id === reference.value);
      if (!ref) throw new Error('Add a tonal reference before mapping the spectrum.');
      return currentTuning(ref);
    };
    const derived = () => {
      const n = count.valueAsNumber;
      switch (source.value) {
        case 'harmonic': return X.harmonicSpectrum(n);
        case 'odd': return X.selectedHarmonicSpectrum({select: 'odd', count: n});
        case 'stretched': return X.stretchedSpectrum(n, {pseudoOctave: pseudo.valueAsNumber});
        case 'mapped': return X.mappedSpectrum(tuning(), n);
        case 'tempered': {
          const spec = JSON.parse(temperament.value), harmonics = [];
          for (let harmonic = 1; harmonic <= 1024 && harmonics.length < n; harmonic++) {
            let factor = harmonic;
            for (const prime of spec.primes.map(BigInt)) {
              if (prime < 2n) throw new Error('Tempered harmonics require prime factors of at least 2.');
              const p = Number(prime);
              while (factor % p === 0) factor /= p;
            }
            if (factor === 1) harmonics.push(harmonic);
          }
          return X.temperedSpectrum(spec, harmonics.length, {harmonics});
        }
        case 'optimise': return X.optimiseSpectrum(spectrum,
          targets.value.trim().split(/\s+/).map(value => ({cents: Number(value)}))).spectrum;
        case 'bar': return X.freeBarSpectrum(Math.min(n, 32));
        case 'stiff': return X.stiffStringSpectrum(n, stiffness.valueAsNumber);
      }
    };
    const showSource = () => {
      for (const [kind, control] of conditional) {
        control.hidden = kind !== source.value;
        control.firstElementChild.disabled = control.hidden;
      }
    };
    source.addEventListener('change', showSource); showSource();
    box.append(form('Construct spectrum', () => {
      const next = derived(), amplitudes = next.partials.map(partial => partial.amplitude);
      const rms = Math.sqrt(amplitudes.reduce((sum, amplitude) => sum + amplitude ** 2, 0));
      const peak = amplitudes.reduce((sum, amplitude) => sum + amplitude, 0);
      edit(instance, key === 'spectrum' ? {spectrum: next, 'output.level': Math.min(1 / rms, 2 / peak, 8)} : {[key]: next});
    }, label('Spectrum source', source), label('Partials', count), ...conditional.values(),
    element('p', 'Constructed levels use the sum-of-partials formula.')));
    if (spectrum.derivation) {
      const derivation = spectrum.derivation;
      const state = element('p');
      if (derivation.method === 'S4') {
        source.value = 'mapped'; showSource();
        const describe = () => {
          state.textContent = !reference.value ? 'Frozen derivation. No tonal reference is selected.' :
            sameTuning(spectrum, tuning()) ? 'Frozen derivation matches the selected reference.' : 'Derived from a different tuning.';
        };
        reference.addEventListener('change', describe); describe();
        box.append(state, button('Re-derive from selected reference', action(() => edit(instance, {[key]: X.rederive(spectrum, tuning())}))));
      } else {
        source.value = 'tempered'; showSource(); temperament.value = JSON.stringify(derivation.source, null, 2);
        const describe = () => {
          try { state.textContent = X.isDerivationStale(spectrum, JSON.parse(temperament.value)) ?
            'Derived from a different temperament.' : 'Frozen derivation matches the entered temperament.'; }
          catch { state.textContent = 'Frozen derivation. Enter a valid temperament to compare.'; }
        };
        temperament.addEventListener('change', describe); describe();
        box.append(state, button('Re-derive from entered temperament', action(() => edit(instance, {[key]: X.rederive(spectrum, JSON.parse(temperament.value))}))));
      }
    }
    box.append(chart('Theory · partials (Hz at 220 Hz nominal)', spectrum.partials.map(p => ({x: 220 * p.ratio, y: p.amplitude})), {stems: true}));
    const models = select([['sethares1993-product', 'Sethares 1993'], ['sethares-min', 'Sethares (minimum)']]);
    const graph = element('div');
    box.append(label('Dissonance model', models), button('Plot dissonance', action(() => {
      const curve = X.dissonanceCurve(spectrum, spectrum, {f0: 220, model: models.value, toCents: 1250, stepCents: 5});
      graph.replaceChildren(chart('Model: ' + curve.label, curve.points.map(point => ({x: point.cents, y: point.value}))));
    })), graph);
    return details('Spectrum and partials', box);
  }

  function instrumentEditor(doc, selected) {
    const sound = doc.sound, instances = Object.values(sound?.instruments ?? {});
    root.replaceChildren();
    if (!instances.length) { root.append(element('p', 'Choose an instrument preset to edit its parameters.')); return; }
    const preferred = instrumentFor(sound, selected[0])?.instanceId;
    const id = instances.some(instance => instance.instanceId === instanceChoice) ? instanceChoice : preferred ?? instances[0].instanceId;
    const chooser = select(instances.map(instance => [instance.instanceId, instance.name]), id);
    chooser.addEventListener('change', () => { instanceChoice = chooser.value; sync(true); });
    root.append(label('Project instrument', chooser));
    const instance = sound.instruments[id];
    if (!definitionAvailable(instance.definition)) { root.append(element('p', 'Instrument definition unavailable.')); return; }
    const def = S.getDefinition(instance.definition.id, instance.definition.version);
    const preset = presets.get(instance.presetOrigin?.presetId);
    const name = input('text', instance.name, {required: true, maxLength: 200});
    // XenSound Studio data (cycles, spectra, macros, routes) is edited in the Instrument panel, not as JSON here.
    const hybrid = def.engine === 'xs-hybrid';
    if (hybrid) root.append(element('p', 'Sources, spectra, cycles, macros and modulation routes: Instrument › Edit.'));
    else if (X.isLegacyDefinition(def.id)) root.append(element('p', 'Classic instrument: it plays as its hybrid patch. Instrument › Edit converts it.'));
    const fields = def.parameters.filter(parameter => parameter.path !== 'spectrum' && !(hybrid && !parameter.range && !parameter.enumValues)).map(parameter => {
      const value = instance.values[parameter.path];
      const field = parameter.enumValues ? select(options(parameter.enumValues), value)
        : parameter.range ? number(value, ...parameter.range) : multiline(JSON.stringify(value));
      const read = () => parameter.enumValues ? field.value : parameter.range ? field.valueAsNumber : JSON.parse(field.value);
      return [parameter.path, label(parameter.label, field), read];
    });
    root.append(details('Instrument parameters', form('Apply parameters', () =>
      edit(instance, Object.fromEntries(fields.map(([path,, read]) => [path, read()])), name.value.trim()),
    label('Name', name), ...fields.map(([, field]) => field))));
    if (preset && preset.definition.id === def.id && preset.definition.version === def.version) {
      const changed = S.differences(instance, preset);
      root.append(element('p', changed.length ? changed.length + ' parameters changed from ' + preset.name + '.' : 'Preset: ' + preset.name));
      if (changed.length) root.append(button('Revert to preset', action(() => edit(instance, preset.values))));
    }
    if (selected.length) root.append(button('Make unique for selection', action(() => {
      const next = uniqueId(sound);
      commit(value => makeUnique(value, selected, id, next), 'Make unique: ' + instance.name);
    })));
    const references = doc.project.context?.collection.references ?? [];
    const spectral = instance.values.spectrum ? 'spectrum'
      : hybrid ? ['a', 'b'].map(slot => slot + '.spectrum').find(path => instance.values[path.replace('spectrum', 'mode')] === 'additive') : null;
    if (spectral) root.append(spectrumEditor(instance, instance.values[spectral], references, spectral));
    const measured = element('div');
    root.append(button('Measure spectrum', action(async () => {
      const ctx = new OfflineAudioContext(1, SR, SR);
      const engine = createXenAudioEngine({createContext: () => offlineAdapter(ctx), outputLimiter: false});
      await engine.prepare(); await engine.prepareInstruments([instance]);
      engine.scheduleInstrumentVoices([{voiceId: 'measure', instrument: instance, dynamic: .14, frequencyHz: 220,
        onsetAudioSeconds: .01, releaseAudioSeconds: .95}], {groupId: 'measure'});
      const pcm = (await ctx.startRendering()).getChannelData(0), bins = powerSpectrum(pcm, SR / 5, 8192);
      const points = [];
      for (let i = 1; i < bins.length / 3; i++) points.push({x: i * SR / 8192, y: Math.sqrt(bins[i])});
      measured.replaceChildren(chart('Measured (rendered offline) · magnitude by Hz', points));
    })), measured);
    if (sound.mix) {
      const route = select([['', 'Direct'], ...sound.mix.buses.map(bus => [bus.busId, bus.busId])], sound.routing[id] ?? '');
      root.append(form('Set output routing', () => commit(value => setRouting(value, id, route.value || null), 'Route ' + instance.name),
        label('Output bus', route)));
    }
  }

  function mixerEditor(sound) {
    const mix = sound?.mix;
    mixRoot.replaceChildren();
    const busId = input('text', 'bus' + ((mix?.buses.length ?? 0) + 1), {required: true, maxLength: 64});
    const applyMix = (next, message) => commit(value => setMix(value, next), message);
    const box = details('Mixer', form('Add bus', () => applyMix({
      buses: [...(mix?.buses ?? []), {busId: busId.value, inserts: []}], returns: mix?.returns ?? []
    }, 'Add mixer bus'), label('New bus ID', busId)));
    mixRoot.append(box);
    if (!mix) return;
    const update = (bus, message) => applyMix({...mix, buses: mix.buses.map(entry => entry.busId === bus.busId ? bus : entry)}, message);
    for (const bus of mix.buses) {
      const gain = number(bus.gainDb, -96, 12), pan = number(bus.pan, -1, 1);
      const mute = input('checkbox', '', {checked: bus.mute}), solo = input('checkbox', '', {checked: bus.solo});
      const type = select(options(Object.keys(effectDefaults)));
      const inserts = element('ol');
      bus.inserts.forEach((effect, i) => {
        const status = X.pitchEffect(effect);
        const item = element('li', effect.type + (status.alterPitch ? ' · pitch-altering ' : ' '));
        item.append(button('Remove', action(() => update({...bus, inserts: bus.inserts.filter((_, index) => index !== i)}, 'Remove ' + effect.type))));
        inserts.append(item);
      });
      box.append(details(bus.busId,
        form('Apply bus controls', () => update({...bus, gainDb: gain.valueAsNumber, pan: pan.valueAsNumber,
          mute: mute.checked, solo: solo.checked}, 'Edit bus ' + bus.busId), label('Gain (dB)', gain), label('Pan', pan), label('Mute', mute), label('Solo', solo)),
        inserts,
        form('Add effect', () => update({...bus, inserts: [...bus.inserts, {type: type.value, ...effectDefaults[type.value]}]}, 'Add ' + type.value), label('Effect', type)),
        button('Remove bus', action(() => {
          const buses = mix.buses.filter(entry => entry.busId !== bus.busId);
          applyMix(buses.length ? {...mix, buses} : null, 'Remove bus ' + bus.busId);
        }))));
    }
    const labels = X.mixReport(mix).pitchAltering;
    if (labels.length) box.append(element('p', 'Pitch-altering: ' + labels.join(', ')));
    const config = multiline(JSON.stringify(mix, null, 2));
    box.append(details('Effect parameters, sends and returns', form('Apply mixer configuration', () =>
      applyMix(JSON.parse(config.value), 'Edit mixer configuration'), label('Mixer configuration (JSON)', config))));
  }

  function expressionEditor(doc, selected) {
    const panel = $('sound-expression');
    panel.hidden = selected.length !== 1;
    if (panel.hidden || !panel.open) return;
    const [id] = selected, sound = doc.sound, inst = instrumentFor(sound, id);
    const stored = sound?.events[id]?.expression;
    const accepted = inst && definitionAvailable(inst.definition) ? X.expressionTargets(S.getDefinition(inst.definition.id, inst.definition.version)) : [];
    const target = select(Object.keys(X.TARGETS).map(key =>
      [key, textForTarget(key) + (accepted.includes(key) ? '' : ' (inactive)')]), laneTarget);
    target.addEventListener('change', () => { laneTarget = target.value; expressionEditor(doc, selected); });
    const lane = stored?.automation?.[laneTarget];
    const bases = select([['event', 'Event seconds'], ['absolute', 'Project seconds'], ['rhythmic', 'Project beats']], lane?.timeBase ?? 'event');
    const law = select(options(X.LAWS), lane?.interpolation ?? X.TARGETS[laneTarget].law);
    const mode = select(options(['absolute', 'relative']), lane?.mode ?? 'absolute');
    const knots = multiline(lane ? lane.knots.map(knot => knot.t + ' ' + knot.v).join('\n') : '0 ' + (laneTarget === 'fm.index' ? 1 : 0));
    const saveLane = next => commit(value => {
      const automation = {...stored?.automation};
      if (next) automation[laneTarget] = next;
      else delete automation[laneTarget];
      return setExpression(value, id, {...stored, automation});
    }, (next ? 'Set ' : 'Remove ') + textForTarget(laneTarget) + ' lane');
    const modulators = stored?.modulators ?? [];
    const modConfig = multiline(JSON.stringify(modulators, null, 2));
    const modType = select(options(X.MODULATOR_TYPES));
    const saveMods = next => commit(value => setExpression(value, id, {...stored, modulators: next}), 'Edit event modulation');
    expressionRoot.replaceChildren(
      form('Apply lane', () => saveLane({timeBase: bases.value, interpolation: law.value, mode: mode.value,
        knots: knots.value.trim().split(/\n+/).map(line => {
          const cells = line.trim().split(/\s+/);
          if (cells.length !== 2) throw new Error('Write one time and value per line.');
          const [t, v] = cells.map(Number); return {t, v};
        })}),
      label('Target', target), label('Time base', bases), label('Interpolation', law), label('Mode', mode),
      label('Knots (time and value, one per line)', knots)),
      ...(lane ? [button('Remove lane', action(() => saveLane(null)))] : []),
      details('Modulators',
        form('Add modulator for this target', () => saveMods([...modulators, {type: modType.value, target: laneTarget,
          depth: X.TARGETS[laneTarget].unit === 'cents' ? 15 : .1, ...(modType.value === 'envelope' ? {} : {rateHz: 3})}]), label('Modulator type', modType)),
        form('Apply modulator settings', () => saveMods(JSON.parse(modConfig.value)), label('Modulators (JSON)', modConfig))));
  }

  function sync(force = false) {
    const doc = getDocument(), selected = [...selection()];
    const key = JSON.stringify(selected) + $('sound-advanced').open + $('sound-expression').open;
    if (!force && key === lastKey && doc.sound === lastSound && doc.project.context === lastContext) return;
    lastKey = key; lastSound = doc.sound; lastContext = doc.project.context;
    if ($('sound-advanced').open) {
      instrumentEditor(doc, selected);
      mixerEditor(doc.sound);
    }
    expressionEditor(doc, selected);
    updateCost();
  }
  return {sync, updateCost};
}
