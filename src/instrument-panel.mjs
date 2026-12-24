// XenSound Studio — the Instrument panel (Browse · Play · Edit · Library).
//
// One working patch is edited at a time. It starts from the chosen preset, project instrument or draft;
// edits change only the working copy (A/B slots, protected as a local draft) until Apply, which is one
// undoable project transaction. Applying an edited shared instrument asks whether to update the shared
// instance (every event using it changes) or to give the selection a new instance. Previews use their
// own cancellation group ("sound-preview") and the same engines as playback; closing the panel, loading
// a project or Stop cancels them.
import * as M from 'xencore';
import {toAudioEvents} from 'xencore/music';
import {instrumentFor,addAssetManifest,addInstrument,assignInstrument,setDefaultInstrument,projectEventIds,readRail,ratioText} from 'xencore/project';
import {createXenAudioEngine} from '@nickvuci/xensound/engine';
import * as S from '@nickvuci/xensound/instruments';
import * as X from '@nickvuci/xensound/synthesis';
import {offlineAdapter} from '@nickvuci/xensound/offline';
import {powerSpectrum} from '@nickvuci/xensound/analysis';
import {definitionAvailable,convertInstrument,editInstrument} from '@nickvuci/xensound/project';
import * as L from './instrument-library.mjs';

const $ = id => globalThis.document.getElementById(id);
const HY = 'xs.hybrid';
const WIDTH_KEY = 'xen-workstation-instrument-width';
const BASIC = 'Built-in oscillator';
const PREVIEW_MODES = [['note', 'Single note'], ['chord', 'Chord'], ['glissando', 'Glissando (one period)'], ['phrase', 'Phrase'], ['selection', 'Selected events']];
const PREVIEW_LIMITS = {events: 64, seconds: 12};

// ---- DOM helpers -------------------------------------------------------------------------------------
function h(tag, props = {}, ...children) {
  const node = globalThis.document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node && !k.includes('-') && k !== 'list' && k !== 'role') node[k] = v;
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
  return node;
}
const fmt = (x, d = 3) => Number.isFinite(x) ? String(Number(x.toPrecision(d))) : String(x);
const db = x => 20 * Math.log10(x);
let uid = 0;
const nextId = stem => 'ip-' + stem + '-' + (++uid);

/** Labelled range + number pair for a numeric parameter (log scale for log parameters). */
function numberControl(spec, value, onChange, {label = spec.label, unit = unitText(spec), hint} = {}) {
  const [lo, hi] = spec.range, log = spec.scale === 'log' && lo > 0;
  const toSlider = v => log ? 1000 * Math.log(v / lo) / Math.log(hi / lo) : 1000 * (v - lo) / (hi - lo);
  const fromSlider = s => log ? lo * (hi / lo) ** (s / 1000) : lo + (hi - lo) * s / 1000;
  const id = nextId('n');
  const slider = h('input', {type: 'range', min: 0, max: 1000, step: 1, value: toSlider(value), 'aria-label': label + (unit ? ' (' + unit + ')' : '')});
  const num = h('input', {type: 'number', id, min: lo, max: hi, step: 'any', value: fmt(value, 6), class: 'ip-num'});
  slider.addEventListener('input', () => { const v = Number(fromSlider(slider.valueAsNumber).toPrecision(6)); num.value = String(v); onChange(v, false); });
  slider.addEventListener('change', () => onChange(Number(num.value), true));
  num.addEventListener('change', () => {
    const v = num.valueAsNumber;
    if (!Number.isFinite(v) || v < lo || v > hi) { num.setCustomValidity('Enter ' + fmt(lo) + '–' + fmt(hi) + '.'); num.reportValidity(); return; }
    num.setCustomValidity(''); slider.value = String(toSlider(v)); onChange(v, true);
  });
  const row = h('div', {class: 'ip-control', 'data-path': spec.path},
    h('label', {for: id, class: 'ip-label', text: label + (unit ? ' (' + unit + ')' : '')}), slider, num);
  if (hint) row.append(hint);
  return row;
}
function enumControl(spec, value, onChange, {label = spec.label, names = {}} = {}) {
  const id = nextId('e');
  const sel = h('select', {id}, spec.enumValues.map(v => new Option(names[v] ?? v, v)));
  sel.value = value;
  sel.addEventListener('change', () => onChange(sel.value, true));
  return h('div', {class: 'ip-control', 'data-path': spec.path}, h('label', {for: id, class: 'ip-label', text: label}), sel);
}
function unitText(spec) {
  return {hz: 'Hz', seconds: 's', cents: 'cents', ratio: 'ratio', gain: 'gain', normalized: '', dB: 'dB', octaves: 'octaves', semitones: 'semitones'}[spec.unit] ?? '';
}
function canvas(label, width = 512, height = 120) {
  const c = h('canvas', {width, height, class: 'ip-canvas', role: 'img', 'aria-label': label});
  return c;
}
function drawLine(c, ys, {lo = -1, hi = 1, clear = true, dash = null, alpha = 1} = {}) {
  const ctx = c.getContext?.('2d');
  if (!ctx) return;
  if (clear) ctx.clearRect(0, 0, c.width, c.height);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = getComputedStyle(c).color || '#888';
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath();
  ys.forEach((y, i) => {
    const px = i / Math.max(1, ys.length - 1) * (c.width - 1), py = (hi - y) / (hi - lo) * (c.height - 4) + 2;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.stroke();
  ctx.restore();
}
function drawStems(c, points, {xMax, clear = true, dash = null, offset = 0} = {}) {
  const ctx = c.getContext?.('2d');
  if (!ctx) return;
  if (clear) ctx.clearRect(0, 0, c.width, c.height);
  ctx.save();
  ctx.strokeStyle = getComputedStyle(c).color || '#888';
  ctx.lineWidth = 2;
  if (dash) ctx.setLineDash(dash);
  for (const {x, y} of points) {
    const px = Math.log2(Math.max(1 / 64, x) * 2) / Math.log2(xMax * 2) * (c.width - 12) + 6 + offset;
    ctx.beginPath(); ctx.moveTo(px, c.height - 2); ctx.lineTo(px, c.height - 2 - Math.max(0, Math.min(1, y)) * (c.height - 6)); ctx.stroke();
  }
  ctx.restore();
}

/** Operator stages from an algorithm such as "2+3>1": [[2,3],[1]] (modulators first, carriers last). */
export function pmStages(algorithm) {
  return algorithm.split(',').map(chain => chain.split('>').map(stage => stage.split('+').map(Number)));
}
function pmDiagram(algorithm, values, prefix) {
  const chains = pmStages(algorithm), NS = 'http://www.w3.org/2000/svg';
  const W = 72 * chains.reduce((n, c) => n + Math.max(...c.map(s => s.length)), 0) + 16, Hh = 56 * Math.max(...chains.map(c => c.length)) + 40;
  const svg = globalThis.document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + Hh); svg.setAttribute('class', 'ip-pm');
  svg.setAttribute('role', 'img');
  const text = chains.map(c => c.map(s => s.map(n => 'operator ' + n).join(' and ')).join(' modulates ')).join('; ');
  svg.setAttribute('aria-label', 'Phase-modulation algorithm ' + algorithm + ': ' + text + '; the last operator of each chain is heard.');
  const el = (tag, attrs, content) => { const n = globalThis.document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (content) n.textContent = content; svg.append(n); return n; };
  let x0 = 8;
  const pos = {};
  for (const chain of chains) {
    const width = Math.max(...chain.map(s => s.length)) * 72;
    chain.forEach((stage, row) => stage.forEach((op, k) => {
      pos[op] = {x: x0 + (width - stage.length * 72) / 2 + k * 72 + 8, y: 8 + row * 56};
    }));
    chain.forEach((stage, row) => { if (row) for (const a of chain[row - 1]) for (const b of stage)
      el('line', {x1: pos[a].x + 28, y1: pos[a].y + 32, x2: pos[b].x + 28, y2: pos[b].y, class: 'ip-pm-edge'}); });
    for (const op of chain.at(-1)) el('line', {x1: pos[op].x + 28, y1: pos[op].y + 32, x2: pos[op].x + 28, y2: Hh - 6, class: 'ip-pm-edge'});
    x0 += width;
  }
  for (const [op, p] of Object.entries(pos)) {
    el('rect', {x: p.x, y: p.y, width: 56, height: 32, rx: 5, class: 'ip-pm-op'});
    el('text', {x: p.x + 28, y: p.y + 20, 'text-anchor': 'middle', class: 'ip-pm-label'}, 'Op ' + op);
    if (values[prefix + '.pm.op' + op + '.feedback'] > 0) el('path', {d: 'M' + (p.x + 56) + ' ' + (p.y + 10) + ' q 12 6 0 12', class: 'ip-pm-edge ip-pm-fb'});
  }
  el('text', {x: W / 2, y: Hh - 1, 'text-anchor': 'middle', class: 'ip-pm-label'}, 'output');
  return svg;
}

/** Exact partial text "n/d" or "n" → [n, d]; "700c" → cents; otherwise null. */
export function parsePartialRatio(text) {
  const t = String(text).trim();
  let m = /^(\d+)(?:\s*\/\s*(\d+))?$/.exec(t);
  if (m) { const n = Number(m[1]), d = Number(m[2] ?? 1); if (n > 0 && d > 0 && Number.isSafeInteger(n) && Number.isSafeInteger(d)) return {n, d}; }
  m = /^(-?\d+(?:\.\d+)?)\s*(?:c|cents?|¢)$/i.exec(t);
  if (m) return {cents: Number(m[1])};
  return null;
}
/** Partial rows [{ratio: text, amplitude, decay}] → validated spectrum with exact or cents provenance. */
export function spectrumFromRows(rows, method = 'User partials') {
  if (!rows.length || rows.length > X.HYBRID_LIMITS.partials) throw new RangeError('Use 1–' + X.HYBRID_LIMITS.partials + ' partials.');
  return X.validateSpectrum({method, partials: rows.map((row, i) => {
    const r = parsePartialRatio(row.ratio);
    if (!r) throw new RangeError('Partial ' + (i + 1) + ': enter a ratio such as 3/2 or 5, or cents such as 701.955c.');
    const decay = Number(row.decay) || 0, amplitude = Number(row.amplitude);
    if (r.cents !== undefined) return {ratio: 2 ** (r.cents / 1200), amplitude, decay, provenance: {kind: 'cents', text: fmt(r.cents, 9) + ' c'}};
    return {...X.jiSpectrum([[r.n, r.d, amplitude, decay]]).partials[0]};
  })});
}
const partialText = p => p.provenance?.kind === 'exact' ? p.provenance.text : p.provenance?.kind === 'cents' ? p.provenance.text.replace(/\s+/, '') : fmt(1200 * Math.log2(p.ratio), 9) + 'c';

/** Period of the active tonal rail: {ratio, label} (an octave when the rail has none). */
export function railPeriod(context) {
  const period = readRail(context)?.tuningRef?.period;
  if (period) {
    try {
      const ratio = M.evaluateIntervalValueRatio(period);
      if (Number.isFinite(ratio) && ratio > 1) {
        const exact = ratioText(period);
        return {ratio, label: (exact ?? fmt(1200 * Math.log2(ratio), 7) + ' c') + (exact === '2/1' ? ' (octave)' : ' (period)'), fromRail: true};
      }
    } catch {}
  }
  return {ratio: 2, label: '2/1 (octave)', fromRail: false};
}

// Destination ids that act on a parameter path (modulation badges at the destination).
const DEST_ALIASES = {'a.cents': ['a.pitch', 'pitch'], 'b.cents': ['b.pitch', 'pitch'], 'drive.amount': ['drive'], 'output.level': ['amp'],
  'a.pm.op1.index': ['a.index'], 'b.pm.op1.index': ['b.index']};
function destinationsFor(path) {
  const own = X.HYBRID_DESTINATIONS.some(d => d.id === path) ? [path] : [];
  return [...own, ...(DEST_ALIASES[path] ?? [])];
}
function routeText(route, values) {
  const dest = X.HYBRID_DESTINATIONS.find(d => d.id === route.destination);
  const src = route.source.startsWith('macro') ? (values.macros?.[Number(route.source.slice(5)) - 1] || X.SOURCE_LABELS[route.source]) : X.SOURCE_LABELS[route.source];
  const unit = X.DESTINATION_UNITS[dest?.unit] ?? '';
  const sign = route.polarity === 'bipolar' ? '±' : route.amount >= 0 ? '+' : '';
  return src + ' ' + sign + fmt(route.amount, 4) + (unit ? ' ' + unit : '');
}

// ---- Factory catalogue -----------------------------------------------------------------------------------
const hybridEntries = X.HYBRID_BANK.map(entry => Object.freeze({preset: entry.preset, family: entry.family, factory: true, bank: entry}));
// The reference sine (plain oscillator) beside the hybrid bank, whose Classic and Spectral families
// hold the retired engines' presets under their old IDs (XenSound D-049).
const referenceEntries = S.BUILTIN_PRESETS.map(preset => Object.freeze({preset, family: 'Reference', factory: true, bank: null}));
export const FACTORY_ENTRIES = Object.freeze([...referenceEntries, ...hybridEntries]);

function storage() { try { return globalThis.localStorage ?? null; } catch { return null; } }

export function createInstrumentPanel({audio, document: getDocument, realized, selection, track = () => null, commit, notice, uniqueId, generatedSample}) {
  const picker = $('sound-picker'), body = picker.querySelector('.sound-picker-body'), choice = $('sound-choice');
  const panes = {browse: $('instrument-browse'), play: $('instrument-play'), edit: $('instrument-edit'), library: $('instrument-library'), mix: $('instrument-mix')};
  const previewMode = $('instrument-preview-mode'), sharedBox = $('instrument-shared');
  let {library, problems} = L.readLibrary(storage());
  if (problems.length) queueMicrotask(() => notice('Instrument library: ' + problems.join(' '), true));
  let tab = 'browse', editTab = 'sources', sourceTab = 'a', working = null, slots = {A: null, B: null}, active = 'A';
  let browse = {query: '', family: '', scope: 'all', active: 0, auto: false}, previewRevision = 0, draftTimer = null, lastSync = null;
  let sharedMode = 'update', shownTrack = null, shownInstrument = null;
  const coarse = globalThis.matchMedia('(pointer: coarse)');

  const current = () => getDocument().sound;
  const ids = () => [...selection()];
  /** What the panel is about: the selected notes, else the active track, else the project default (a plain project with one track). */
  function scope() {
    const selected = ids(), on = selected.length ? null : track();
    return on ? {track: on, events: on.events} : {track: null, events: selected};
  }
  /** The instrument that new notes on a track play with. */
  const trackInstrument = (sound, on) => sound?.instruments[on.instrument] ?? instrumentFor(sound, null);
  const entries = () => [...FACTORY_ENTRIES, ...L.userEntries(library)];
  const presetById = id => entries().find(e => e.preset.presetId === id)?.preset ?? null;
  const entryOf = id => FACTORY_ENTRIES.find(e => e.preset.presetId === id) ?? null;
  const isHybrid = () => working?.definition.id === HY;
  const dirty = () => !!working && JSON.stringify(working.values) !== JSON.stringify(working.baseValues);
  const saveLibrary = () => { const s = storage(); const error = s ? L.writeLibrary(s, library) : 'Local storage is unavailable.'; if (error) notice(error, true); };
  const run = fn => async event => { event?.preventDefault?.(); try { await fn(event); } catch (error) { notice('Instrument: ' + error.message, true); } };

  // ---- Choice and working patch ----------------------------------------------------------------------
  function resolveChoice(value) {
    const [kind, id] = value.split(/:(.*)/s), sound = current(), inherits = ids().length > 0 || !!track();
    if (kind === 'preset') { const preset = presetById(id); if (!preset) throw new Error('Unknown preset ' + id + '.'); return {kind, id, preset, name: preset.name, definition: preset.definition, values: preset.values, presetId: id}; }
    if (kind === 'instance') {
      const inst = sound?.instruments[id];
      if (!inst) throw new Error('Unknown project instrument ' + id + '.');
      return {kind, id, instance: inst, name: inst.name, definition: inst.definition, values: inst.values, presetId: inst.presetOrigin?.presetId ?? null};
    }
    if (kind === 'draft') { const d = library.draft; return {kind, id: 'draft', name: d.name, definition: d.definition, values: d.values, presetId: d.basePresetId, draftOf: d}; }
    const inst = inherits ? null : instrumentFor(sound, null);
    return {kind: 'default', id: null, instance: inst, name: inst?.name ?? BASIC, definition: inst?.definition ?? null, values: inst?.values ?? null, presetId: inst?.presetOrigin?.presetId ?? null};
  }
  function load(value, {quiet = false} = {}) {
    if (dirty() && !quiet) notice('Unsaved edits to ' + working.name + ' are kept as a draft (Library › Restore draft).');
    const r = convertRetired(resolveChoice(value), quiet);
    const available = r.definition && definitionAvailable(r.definition);
    working = available ? {...r, baseValues: r.values} : r.values ? {...r, unavailable: true, values: null, baseValues: null} : {...r, values: null, baseValues: null};
    if (working.values === null) working.definition = available ? r.definition : working.definition;
    slots = {A: working.values, B: null}; active = 'A';
    if (r.kind === 'preset' && !quiet) { library = L.touchRecent(library, r.id); saveLibrary(); }
    describe();
    render();
  }
  // An instrument of a retired definition (XenSound D-049) opens as its hybrid patch: the working copy is
  // converted, so applying it stores the hybrid instrument; the project keeps the original until then.
  function convertRetired(r, quiet) {
    if (!r.definition || !X.isLegacyDefinition(r.definition.id) || !r.values) return r;
    const c = X.toHybrid(S.instantiate({definition: r.definition, values: r.values}, {instanceId: 'working'}));
    if (!quiet) notice(r.name + ' is a classic instrument; it opens as its hybrid patch' + (c.losses.length ? '. ' + c.losses.join(' ') : '.'), c.losses.length > 0);
    return {...r, definition: c.instance.definition, values: c.instance.values, converted: true};
  }
  function describe() {
    const text = !working ? '' : working.unavailable ? working.name + ' uses an instrument definition this build does not have.'
      : working.kind === 'preset' ? (working.preset.description || working.preset.tags.join(', '))
      : working.kind === 'instance' ? 'Shared project instrument' + (working.presetId ? ' (from ' + (presetById(working.presetId)?.name ?? working.presetId) + ')' : '') + '.'
      : working.kind === 'draft' ? 'Restored draft.' : '';
    $('sound-preset-description').textContent = text;
  }
  function setValues(values) {
    working.values = values; slots[active] = values;
    scheduleDraft();
  }
  /** Validate and apply parameter changes to the working patch. */
  function edit(changes, {rebuild = false} = {}) {
    if (!working?.values) return;
    try {
      const next = S.instantiate({definition: working.definition, values: {...working.values, ...changes}}, {instanceId: 'working'}).values;
      setValues(next);
      refreshLive();
      if (rebuild) renderPane();
    } catch (error) { notice('Instrument: ' + error.message, true); }
  }
  function keepDraft() {
    clearTimeout(draftTimer);
    if (!working?.values) return;
    library = dirty() ? L.setDraft(library, {basePresetId: working.presetId, instanceId: working.kind === 'instance' ? working.id : null,
      name: working.name, definition: working.definition, values: working.values, savedAt: Date.now()}) : library;
    saveLibrary();
  }
  function scheduleDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => { keepDraft(); if (tab === 'library') renderPane(); }, 400);
  }

  // ---- Sync with the project (assignment, choices) -----------------------------------------------------
  function usersOf(sound, instanceId) {
    return projectEventIds(getDocument().project).filter(id => instrumentFor(sound, id)?.instanceId === instanceId);
  }
  function sync(sound, selected) {
    const on = selected.length ? null : track(), own = on && trackInstrument(sound, on);
    // Another track opens on its own instrument. Edits that were not applied belong to the one before, and become the draft.
    const switched = !!on && on.id !== shownTrack, edits = switched && dirty();
    const follow = switched || (!!on && (own?.instanceId ?? null) !== shownInstrument && !dirty());
    if (edits) keepDraft();
    if (on) { shownTrack = on.id; shownInstrument = own?.instanceId ?? null; }
    const previous = follow ? (own ? 'instance:' + own.instanceId : 'default') : choice.value;
    const options = [new Option(selected.length || on ? 'Use project default' : BASIC, 'default')];
    const group = (label, items) => { const g = h('optgroup', {label}); g.append(...items); return g; };
    const instances = Object.values(sound?.instruments ?? {});
    if (instances.length) options.push(group('Project instruments', instances.map(i => new Option(i.name, 'instance:' + i.instanceId))));
    if (library.draft) options.push(group('Draft', [new Option('Draft: ' + library.draft.name, 'draft')]));
    if (library.user.length) options.push(group('My patches', library.user.map(p => new Option(p.name, 'preset:' + p.presetId))));
    const families = new Map();
    for (const e of FACTORY_ENTRIES) { if (!families.has(e.family)) families.set(e.family, []); families.get(e.family).push(new Option(e.preset.name, 'preset:' + e.preset.presetId)); }
    for (const [family, items] of families) options.push(group(family, items));
    choice.replaceChildren(...options);
    const keep = [...choice.options].some(o => o.value === previous);
    choice.value = keep ? previous : 'default';
    const instance = selected.length ? (new Set(selected.map(id => instrumentFor(sound, id))).size === 1 ? instrumentFor(sound, selected[0]) : null) : instrumentFor(sound, null);
    const distinct = new Set(selected.map(id => instrumentFor(sound, id)));
    const assignment = distinct.size > 1 ? 'Mixed instruments (' + distinct.size + ')' : instance?.name ?? BASIC;
    const defaultName = instrumentFor(sound, null)?.name ?? BASIC;
    const others = on ? on.events.filter(id => instrumentFor(sound, id) !== own).length : 0;
    $('sound-assignment').textContent = on ? on.name + ': ' + (own?.name ?? BASIC) + (sound?.instruments[on.instrument] ? '' : ' (project default)') +
      (others ? ' · ' + others + (others === 1 ? ' note has another' : ' notes have others') : '') : selected.length ? 'Selection (' + selected.length + '): ' + assignment + ' · Default: ' + defaultName : 'Project default: ' + assignment;
    // Reload the working patch only when it is clean (never discard edits because the project changed).
    const key = choice.value + '|' + JSON.stringify(selected) + '|' + (on?.id ?? '');
    if (edits) load(choice.value);
    else if (!working || (!dirty() && (lastSync !== key || working.kind === 'instance' || working.kind === 'default'))) {
      try { load(choice.value, {quiet: true}); } catch { load('default', {quiet: true}); }
    } else if (working.kind === 'instance' && !sound?.instruments[working.id]) load('default', {quiet: true});
    lastSync = key;
    refreshBar();
  }

  // ---- Apply --------------------------------------------------------------------------------------------
  function applyPlan(asDefault = false) {
    const sound = current(), {track: on, events: selected} = asDefault ? {track: null, events: []} : scope();
    if (!working || working.values === null) {
      if (working?.kind === 'instance') return {on, selected, reuse: working.id, label: working.name};
      if (working?.unavailable) throw new Error(working.name + ' is unavailable in this build.');
      return {on, selected, reuse: null, label: on || selected.length ? 'project default' : BASIC};
    }
    if (working.kind === 'instance') {
      if (!dirty() && !working.converted) return {on, selected, reuse: working.id, label: working.name};
      const users = usersOf(sound, working.id), others = users.filter(id => !selected.includes(id));
      if (sharedMode === 'update' || (!on && !selected.length)) return {on, selected, update: working.id, label: working.name, others: others.length};
    }
    return {on, selected, add: true, label: working.name};
  }
  async function apply(asDefault = false) {
    const before = getDocument();
    const plan = applyPlan(asDefault);
    const sample = working?.presetId === 'xs.sample-reference' && plan.add ? await generatedSample() : null;
    if (before !== getDocument()) throw new Error('The project changed. Choose the instrument again.');
    const values = working?.values, definition = working?.definition, base = working?.preset ?? presetById(working?.presetId);
    const assigned = plan.add ? uniqueId(current()) : plan.reuse ?? plan.update ?? null;
    commit(sound => {
      let next = sound;
      if (plan.update) next = working.converted ? convertInstrument(next, plan.update, values) : editInstrument(next, plan.update, values);
      if (plan.add) {
        if (sample) next = addAssetManifest(next, sample.manifest);
        const source = base && base.definition.id === definition.id && base.definition.version === definition.version
          ? {...base, values} : {definition, values};
        next = addInstrument(next, S.instantiate(source, {instanceId: assigned, name: working.name}));
      }
      if (!next && !assigned) return next;
      if (plan.on) return assignInstrument(next, plan.selected, assigned);
      return plan.selected.length ? assignInstrument(next, plan.selected, assigned) : setDefaultInstrument(next, assigned);
    }, (plan.on ? 'Set instrument of ' + plan.on.name + ': ' : plan.selected.length ? 'Assign ' : 'Set default: ') + plan.label + (plan.update ? ' (updated shared instrument)' : ''),
      plan.on ? {id: plan.on.id, instrument: assigned} : null);
    if (plan.add || plan.update) {
      // The applied patch becomes the clean baseline; the draft is no longer needed.
      // A delayed draft refresh would rebuild Library and erase a name
      // entered immediately after Apply.
      clearTimeout(draftTimer);
      working.baseValues = working.values;
      working.converted = false;
      if (library.draft) { library = L.setDraft(library, null); saveLibrary(); }
    }
    // The track now has this instrument, so further edits are to it and not to the preset it came from.
    if (plan.on && plan.add) { sync(current(), ids()); choice.value = 'instance:' + assigned; load(choice.value, {quiet: true}); }
  }

  // ---- Preview ------------------------------------------------------------------------------------------
  function previewInstrument() {
    if (!working?.values) return working?.kind === 'instance' || working?.kind === 'default' ? working.instance ?? null : null;
    return S.instantiate({definition: working.definition, values: working.values}, {instanceId: 'preview'});
  }
  function previewNotes(mode, root) {
    const entry = entryOf(working?.presetId)?.bank;
    const r = entry?.register.root ?? root;
    if (mode === 'chord') return (entry?.chord ?? [1, 5 / 4, 3 / 2, 2]).map((ratio, i) => ({hz: r * ratio, start: 0.025 * i, duration: 1.6}));
    if (mode === 'phrase') return (entry?.phrase ?? [1, 9 / 8, 5 / 4, 3 / 2, 5 / 4, 1].map((ratio, i) => ({ratio, start: 0.3 * i, duration: 0.28})))
      .map(n => ({hz: r * n.ratio, start: n.start, duration: n.duration}));
    if (mode === 'glissando') {
      const period = railPeriod(getDocument().project.context).ratio;
      return [{hz: r, start: 0, duration: 2, curve: [{offsetSeconds: 0, hz: r}, {offsetSeconds: 0.3, hz: r}, {offsetSeconds: 1.7, hz: r * period}, {offsetSeconds: 2, hz: r * period}]}];
    }
    return [{hz: r, start: 0, duration: 1.2}];
  }
  /** What these notes sound like, from the first of them on. */
  function notesOf(chosen, seconds = PREVIEW_LIMITS.seconds) {
    // In seconds and pitches, whatever the notes are tied to in the project.
    const music = realized(), selected = new Set(chosen);
    const events = music.events.filter(e => selected.has(e.id)).sort((a, b) => a.start - b.start).slice(0, PREVIEW_LIMITS.events);
    if (!events.length) throw new Error('Select events to preview them with this instrument.');
    const from = events[0].start;
    const audioEvents = toAudioEvents({...music, events}, {fromSeconds: from});
    return audioEvents.filter(e => e.onsetAudioSeconds < seconds).map(e => ({start: e.onsetAudioSeconds, duration: Math.min(e.releaseAudioSeconds, seconds) - e.onsetAudioSeconds,
      hz: e.frequencyHz ?? e.pitchCurve[0].hz, curve: e.pitchCurve?.filter(p => p.offsetSeconds <= Math.min(e.releaseAudioSeconds, seconds) - e.onsetAudioSeconds), dynamic: e.gain}));
  }
  async function preview(mode = previewMode.value, candidate = previewInstrument(), given = null) {
    const request = ++previewRevision;
    await audio.prepare({retryResume: true});
    if (candidate && !definitionAvailable(candidate.definition)) throw new Error(candidate.name + ' is unavailable.');
    if (candidate?.definition.id === 'xs.sample') {
      if (working?.presetId === 'xs.sample-reference') await generatedSample();
      else throw new Error('Preview sample instruments from Properties › Advanced sound.');
    }
    const notes = given ?? (mode === 'selection' ? notesOf(ids()) : previewNotes(mode, 220));
    if (candidate) {
      const info = audio.getInstrumentInfo(candidate), fx = candidate.definition.id === HY ? X.fxCost(candidate.values) : 0;
      const status = audio.getStatus(), need = notes.length * info.costPerVoice + fx, free = status.budget - status.budgetUsed;
      if (need > free) throw new Error('Preview needs ' + fmt(need) + ' OVE; ' + fmt(free) + ' OVE is free. Stop playback or choose fewer notes.');
      await audio.prepareInstruments([candidate]);
    }
    if (request !== previewRevision) return;
    audio.cancelGroup('sound-preview');
    const t0 = audio.currentTime() + 0.05;
    const events = notes.map((n, i) => {
      const e = {voiceId: 'preview-' + i, onsetAudioSeconds: t0 + n.start, releaseAudioSeconds: t0 + n.start + n.duration};
      return n.curve && n.curve.length > 1 ? {...e, pitchCurve: n.curve} : {...e, frequencyHz: n.hz};
    });
    if (candidate) audio.scheduleInstrumentVoices(events.map((e, i) => ({...e, instrument: candidate, dynamic: notes[i].dynamic ?? 0.14})), {groupId: 'sound-preview'});
    else audio.scheduleFrequencyVoices(events.map((e, i) => ({...e, gain: notes[i].dynamic ?? 0.14})), {groupId: 'sound-preview'});
  }
  /** The first seconds of a track's own notes with this instrument (null: the basic sound), or a few notes when it has none. */
  const previewTrack = (events, instrument) => preview('note', instrument,
    events.length ? notesOf(events, 2.5) : [1, 5 / 4, 3 / 2].map((ratio, i) => ({hz: 220 * ratio, start: 0.3 * i, duration: 0.6})));
  function stopPreview() { previewRevision++; audio.cancelGroup('sound-preview'); }

  // ---- Tabs -----------------------------------------------------------------------------------------------
  function selectTab(next, focus = false) {
    tab = next;
    for (const [name, pane] of Object.entries(panes)) {
      const button = $('instrument-tab-' + name);
      button.setAttribute('aria-selected', String(name === tab)); button.tabIndex = name === tab ? 0 : -1;
      pane.hidden = name !== tab;
      if (focus && name === tab) button.focus();
    }
    renderPane();
  }
  function render() { renderPane(); refreshBar(); }
  function renderPane() {
    if (!picker.open) return;
    ({browse: renderBrowse, play: renderPlay, edit: renderEdit, library: renderLibrary, mix: () => {}})[tab]();
  }
  /** Updates that do not rebuild controls (cost, badges, previews, bar). */
  function refreshLive() {
    for (const node of body.querySelectorAll('[data-live]')) node.dispatchEvent(new CustomEvent('refresh'));
    refreshBar();
  }
  function live(node, update) { node.dataset.live = ''; node.addEventListener('refresh', () => update(node)); update(node); return node; }

  function refreshBar() {
    const {track: on, events: selected} = scope(), sound = current();
    const apply = $('sound-apply'), asDefault = $('instrument-apply-default');
    const without = projectEventIds(getDocument().project).filter(id => !sound?.events[id]?.instrument).length;
    apply.textContent = on ? 'Set for ' + on.name : selected.length ? 'Assign to selection (' + selected.length + ')' : 'Set project default';
    apply.title = on ? 'New notes on ' + on.name + ' and the ' + selected.length + ' already there' : selected.length ? 'Assign to the ' + selected.length + ' selected events' : 'Use for the ' + without + ' events without their own instrument';
    asDefault.hidden = !on && !selected.length;
    asDefault.textContent = 'Set project default (' + without + ' events)';
    const edited = working?.kind === 'instance' && (dirty() || working.converted);
    sharedBox.hidden = !edited;
    if (edited) {
      const users = usersOf(sound, working.id), others = users.filter(id => !selected.includes(id)).length;
      if (!on && !selected.length) sharedMode = 'update';
      sharedBox.replaceChildren(h('legend', {text: working.name + ' is shared by ' + users.length + ' event' + (users.length === 1 ? '' : 's') + '.'}),
        ...[['update', 'Update shared instrument (' + users.length + ' events change)'], ['new', 'Apply to ' + (on ? on.name : 'selection') + ' as new instance' + (others ? ' (' + others + ' other events keep it)' : '')]]
          .filter(([v]) => v === 'update' || on || selected.length).map(([v, text]) => {
            const id = nextId('shared');
            const input = h('input', {type: 'radio', name: 'instrument-shared', id, value: v, checked: sharedMode === v, onchange: () => { sharedMode = v; }});
            return h('div', {class: 'ip-radio'}, input, h('label', {for: id, text}));
          }));
    }
    $('instrument-dirty').textContent = dirty() ? 'Edited · not applied' : working?.converted ? 'Converted to hybrid · not applied' : '';
  }

  // ---- Browse -------------------------------------------------------------------------------------------
  function renderBrowse() {
    const pane = panes.browse;
    const list = L.searchPresets(entries(), {...browse, library});
    browse.active = Math.max(0, Math.min(browse.active, list.length - 1));
    const listbox = h('ul', {role: 'listbox', id: 'instrument-results', class: 'ip-results', tabIndex: 0, 'aria-label': 'Presets (' + list.length + ')'});
    const optionId = i => 'instrument-option-' + i;
    list.forEach((e, i) => {
      const fav = L.isFavorite(library, e.preset.presetId), bank = e.bank;
      const selected = working?.kind === 'preset' && working.id === e.preset.presetId;
      listbox.append(h('li', {role: 'option', id: optionId(i), 'aria-selected': String(selected), class: i === browse.active ? 'ip-active' : '',
        'data-preset': e.preset.presetId, onclick: () => { browse.active = i; choose(e.preset.presetId); }},
        h('span', {class: 'ip-name', text: (fav ? '★ ' : '') + e.preset.name}),
        h('span', {class: 'ip-meta subtle', text: e.family + (bank ? ' · ' + bank.costRating + ' load' : '')})));
    });
    if (list.length) listbox.setAttribute('aria-activedescendant', optionId(browse.active));
    const move = i => {
      browse.active = Math.max(0, Math.min(list.length - 1, i));
      for (const li of listbox.children) li.classList.toggle('ip-active', li.id === optionId(browse.active));
      listbox.setAttribute('aria-activedescendant', optionId(browse.active));
      $(optionId(browse.active))?.scrollIntoView({block: 'nearest'});
      if (browse.auto) void preview('note', S.instantiate(list[browse.active].preset, {instanceId: 'preview'})).catch(error => notice('Preview: ' + error.message, true));
    };
    listbox.addEventListener('keydown', event => {
      const step = {ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8}[event.key];
      if (step) { event.preventDefault(); move(browse.active + step); }
      else if (event.key === 'Home') { event.preventDefault(); move(0); }
      else if (event.key === 'End') { event.preventDefault(); move(list.length - 1); }
      else if (event.key === 'Enter' && list[browse.active]) { event.preventDefault(); choose(list[browse.active].preset.presetId); }
      else if (event.key === ' ' && list[browse.active]) { event.preventDefault(); playActive(); }
    });
    const playActive = run(() => list[browse.active] && preview('note', S.instantiate(list[browse.active].preset, {instanceId: 'preview'})));
    const search = h('input', {type: 'search', id: 'instrument-search', value: browse.query, placeholder: 'Name, tag or tuning', 'aria-controls': 'instrument-results'});
    search.addEventListener('input', () => { browse.query = search.value; browse.active = 0; const at = search.selectionStart; renderBrowse(); const s = $('instrument-search'); s.focus(); s.setSelectionRange(at, at); });
    const families = [...new Set(entries().map(e => e.family))];
    const family = h('select', {id: 'instrument-family'}, new Option('All families', ''), families.map(f => new Option(f, f)));
    family.value = browse.family;
    family.addEventListener('change', () => { browse.family = family.value; browse.active = 0; renderBrowse(); });
    const scopes = h('div', {class: 'ip-scopes', role: 'group', 'aria-label': 'Show'}, [['all', 'All'], ['favorites', 'Favorites'], ['recent', 'Recent'], ['user', 'My patches']].map(([v, text]) =>
      h('button', {type: 'button', 'aria-pressed': String(browse.scope === v), text, onclick: () => { browse.scope = v; browse.active = 0; renderBrowse(); }})));
    const auto = h('input', {type: 'checkbox', id: 'instrument-auto', checked: browse.auto, onchange: () => { browse.auto = auto.checked; }});
    pane.replaceChildren(
      h('div', {class: 'ip-row'}, h('label', {for: 'instrument-search', text: 'Search'}), search),
      h('div', {class: 'ip-row'}, h('label', {for: 'instrument-family', text: 'Family'}), family),
      scopes,
      h('p', {class: 'subtle', 'aria-live': 'polite', text: list.length + ' presets · ' + (coarse.matches ? 'Tap one to choose it' : '↑↓ move · Enter choose · Space play')}),
      listbox,
      h('div', {class: 'buttons'}, h('button', {type: 'button', id: 'instrument-play-active', text: 'Play highlighted', onclick: playActive}),
        h('span', {class: 'ip-check'}, auto, h('label', {for: 'instrument-auto', text: 'Auto-audition while browsing'}))));
  }
  function choose(presetId) {
    choice.value = 'preset:' + presetId;
    load(choice.value);
  }

  // ---- Play -----------------------------------------------------------------------------------------------
  function renderPlay() {
    const pane = panes.play;
    if (!working?.values) {
      pane.replaceChildren(h('p', {text: working?.unavailable ? working.name + ' is unavailable in this build; it plays the default where possible.' : 'The built-in oscillator has no controls. Choose a preset in Browse.'}));
      return;
    }
    const spec = path => S.getDefinition(working.definition.id, working.definition.version).parameters.find(p => p.path === path);
    const presetId = working.presetId, fav = presetId && L.isFavorite(library, presetId);
    const head = h('div', {class: 'ip-play-head'},
      h('h3', {class: 'ip-title', text: working.name}),
      presetId ? h('button', {type: 'button', 'aria-pressed': String(!!fav), text: fav ? '★ Favorite' : '☆ Favorite',
        onclick: () => { library = L.toggleFavorite(library, presetId); saveLibrary(); renderPlay(); }}) : null);
    const ab = h('div', {class: 'buttons ip-ab', role: 'group', 'aria-label': 'Compare'},
      ['A', 'B'].map(slot => h('button', {type: 'button', 'aria-pressed': String(active === slot), text: 'Version ' + slot, onclick: () => {
        if (active === slot) return;
        slots[active] = working.values; active = slot;
        if (!slots[slot]) slots[slot] = working.values;
        working.values = slots[slot]; scheduleDraft(); render();
      }})),
      h('button', {type: 'button', text: 'Copy ' + active + ' to ' + (active === 'A' ? 'B' : 'A'), onclick: () => { slots[active === 'A' ? 'B' : 'A'] = working.values; notice('Copied version ' + active + '.'); }}));
    const controls = [];
    if (isHybrid()) {
      const names = working.values.macros ?? [];
      for (let i = 1; i <= 4; i++) {
        const routed = (working.values.routes ?? []).filter(r => r.source === 'macro' + i);
        controls.push(numberControl(spec('macro' + i), working.values['macro' + i], v => edit({['macro' + i]: v}),
          {label: names[i - 1] || 'Macro ' + i, unit: '', hint: h('span', {class: 'ip-badge subtle', text: routed.length ? routed.map(r => X.DESTINATION_LABELS[r.destination]).join(', ') : 'Not routed'})}));
      }
    }
    const levelSpec = spec('output.level');
    if (levelSpec) {
      const base = working.baseValues?.['output.level'] || 1;
      controls.push(numberControl({...levelSpec, range: [-24, Math.min(12, db(levelSpec.range[1] / base))], scale: 'linear'}, Number(db(working.values['output.level'] / base).toFixed(2)),
        v => edit({'output.level': Math.min(levelSpec.range[1], base * 10 ** (v / 20))}), {label: 'Output level (relative to the loaded patch)', unit: 'dB'}));
    }
    const cost = live(h('p', {class: 'subtle', id: 'instrument-cost'}), node => {
      if (!working?.values) return;
      const inst = previewInstrument(), info = audio.getInstrumentInfo(inst), status = audio.getStatus();
      const fx = isHybrid() ? X.fxCost(working.values) : 0;
      node.textContent = 'Cost ' + fmt(info.costPerVoice) + ' OVE per voice' + (isHybrid() ? ' (' + X.costRating(info.costPerVoice) + ')' : '') +
        (fx ? ' + ' + fmt(fx) + ' OVE effects per instrument' : '') + ' · about ' + Math.floor((status.budget - fx) / info.costPerVoice) + ' voices fit the ' + status.budget + ' OVE budget · tail ' + fmt(info.tailSeconds) + ' s';
    });
    pane.replaceChildren(head, ab, ...controls, cost, h('div', {class: 'buttons'},
      h('button', {type: 'button', text: 'Init patch', onclick: () => choose(X.HYBRID_INIT_ID)}),
      h('button', {type: 'button', text: 'Edit sound', onclick: () => selectTab('edit', true)}),
      dirty() ? h('button', {type: 'button', text: 'Revert edits', onclick: () => { setValues(working.baseValues); render(); }}) : null));
  }

  // ---- Edit -----------------------------------------------------------------------------------------------
  function control(path, options = {}) {
    const def = S.getDefinition(working.definition.id, working.definition.version), spec = def.parameters.find(p => p.path === path);
    if (!spec) return null;
    const value = working.values[path];
    const node = spec.enumValues ? enumControl(spec, value, v => edit({[path]: v}, {rebuild: options.rebuild}), options)
      : numberControl(spec, value, (v, final) => edit({[path]: v}, {rebuild: final && options.rebuild}), options);
    if (isHybrid()) {
      const dests = destinationsFor(path);
      if (dests.length) node.append(live(h('span', {class: 'ip-badge'}), badge => {
        const routes = (working.values.routes ?? []).filter(r => dests.includes(r.destination));
        badge.textContent = routes.length ? '⤳ ' + routes.map(r => routeText(r, working.values)).join('; ') : '';
        badge.title = routes.length ? 'Modulation depth at this destination' : '';
      }));
    }
    return node;
  }
  function group(title, ...nodes) { return h('fieldset', {class: 'ip-group'}, h('legend', {text: title}), ...nodes.flat().filter(Boolean)); }
  function subTabs(items, value, set, label) {
    return h('div', {class: 'ip-subtabs', role: 'group', 'aria-label': label}, items.map(([v, text]) =>
      h('button', {type: 'button', 'aria-pressed': String(value === v), text, onclick: () => { set(v); renderEdit(); }})));
  }
  function renderEdit() {
    const pane = panes.edit;
    if (!working?.values) { pane.replaceChildren(h('p', {text: working?.unavailable ? working.name + ' is unavailable in this build.' : 'The built-in oscillator has no parameters. Choose a preset in Browse, or Init patch in Play.'})); return; }
    if (!isHybrid()) {
      const def = S.getDefinition(working.definition.id, working.definition.version);
      pane.replaceChildren(h('p', {class: 'subtle', text: 'Parameters of ' + def.name + '. Spectra, samples and data are edited in Properties › Advanced sound.'}),
        ...def.parameters.filter(p => p.range || p.enumValues).map(p => control(p.path)));
      return;
    }
    const v = working.values;
    const stage = (id, text, detail) => h('button', {type: 'button', class: 'ip-stage', 'aria-pressed': String(editTab === id), onclick: () => { editTab = id; renderEdit(); }},
      h('strong', {text}), h('span', {class: 'subtle', text: detail}));
    const srcText = X => v[X + '.mode'] === 'off' ? 'off' : v[X + '.mode'] === 'wavetable' ? (v[X + '.table'] === 'custom' ? 'custom cycle' : X_TABLE(v[X + '.table'])) : v[X + '.mode'] === 'pm' ? 'PM ' + v[X + '.pm.algorithm'] : 'additive ' + (v[X + '.spectrum']?.partials.length ?? 0);
    const fxOn = ['fx.drive', 'fx.chorus.mix', 'fx.delay.mix', 'fx.reverb.mix'].filter(k => v[k] > 0).map(k => k.split('.')[1]);
    const overview = h('div', {class: 'ip-flow', role: 'group', 'aria-label': 'Signal flow'},
      stage('sources', 'Sources', 'A ' + srcText('a') + ' · B ' + srcText('b') + (v['sub.level'] > 0 ? ' · sub' : '') + (v['noise.level'] > 0 ? ' · noise' : '')),
      h('span', {'aria-hidden': 'true', text: '→'}),
      stage('filter', 'Filter', v['filter.mode'] === 'off' ? 'off' : v['filter.mode'] + ' ' + fmt(v['filter.cutoff']) + ' Hz' + (v['drive.amount'] > 0 ? ' · drive' : '')),
      h('span', {'aria-hidden': 'true', text: '→'}),
      stage('effects', 'Effects', fxOn.length ? fxOn.join(', ') : 'none'),
      h('span', {class: 'ip-flow-gap'}),
      stage('modulation', 'Modulation', (v.routes?.length ?? 0) + ' routes'));
    const content = {sources: editSources, filter: editFilter, modulation: editModulation, effects: editEffects}[editTab]();
    pane.replaceChildren(overview, ...content);
  }
  const X_TABLE = id => X.WAVETABLES[id]?.name ?? id;

  function periodControls(path) {
    const period = railPeriod(getDocument().project.context);
    const ratio = working.values[path];
    const exact = h('input', {type: 'text', class: 'ip-num', id: nextId('ratio'), placeholder: 'e.g. 3/2', 'aria-label': 'Set ' + path + ' to an exact ratio'});
    return h('div', {class: 'ip-period'},
      h('span', {class: 'subtle', text: (period.fromRail ? 'Tonal rail period ' : 'No rail period; ') + period.label}),
      h('button', {type: 'button', text: '− 1 ' + (period.label.includes('octave') ? 'octave' : 'period'), disabled: ratio / period.ratio < 1 / 16, onclick: () => edit({[path]: ratio / period.ratio}, {rebuild: true})}),
      h('button', {type: 'button', text: '+ 1 ' + (period.label.includes('octave') ? 'octave' : 'period'), disabled: ratio * period.ratio > 16, onclick: () => edit({[path]: ratio * period.ratio}, {rebuild: true})}),
      exact, h('button', {type: 'button', text: 'Set ratio', onclick: () => {
        const r = parsePartialRatio(exact.value);
        if (!r || r.cents !== undefined && !Number.isFinite(r.cents)) return notice('Enter a ratio such as 3/2.', true);
        edit({[path]: r.cents !== undefined ? 2 ** (r.cents / 1200) : r.n / r.d}, {rebuild: true});
      }}));
  }
  function editSources() {
    const v = working.values, X0 = sourceTab;
    const tabs = subTabs([['a', 'Source A'], ['b', 'Source B'], ['extra', 'Sub and noise']], sourceTab, t => { sourceTab = t; }, 'Source');
    if (X0 === 'extra') return [tabs, group('Sub oscillator', control('sub.level'), control('sub.octave', {label: 'Sub octave (octaves below)'}), control('sub.wave')),
      group('Noise', control('noise.level'), control('noise.color'))];
    const mode = v[X0 + '.mode'];
    const out = [tabs, group('Source ' + X0.toUpperCase(), control(X0 + '.mode', {rebuild: true}), mode === 'off' ? null : [
      control(X0 + '.level'), control(X0 + '.pan'), control(X0 + '.ratio', {label: 'Ratio to the note (exact ratios keep tuning; see period buttons)', rebuild: true}), periodControls(X0 + '.ratio'),
      control(X0 + '.cents', {label: 'Pitch offset from the note (detunes the tuning)', unit: 'cents'}), control(X0 + '.phase')])];
    if (mode === 'wavetable') out.push(wavetableEditor(X0));
    if (mode === 'additive') out.push(additiveEditor(X0));
    if (mode === 'pm') out.push(pmEditor(X0));
    return out;
  }
  function wavetableEditor(X0) {
    const v = working.values, custom = v[X0 + '.table'] === 'custom';
    const wave = canvas('Waveform of source ' + X0.toUpperCase() + ' at the current table position'), spec = canvas('Harmonic magnitudes (first 64)', 512, 80);
    live(wave, () => {
      const source = custom ? working.values[X0 + '.cycle'] : working.values[X0 + '.table'];
      if (!source) return;
      const p = X.framePreview(source, working.values[X0 + '.position']);
      drawLine(wave, p.wave, {lo: -1.1, hi: 1.1});
      drawStems(spec, p.harmonics.map((y, i) => ({x: i + 1, y: y / Math.max(1e-9, ...p.harmonics)})), {xMax: 64});
    });
    const nodes = [control(X0 + '.table', {rebuild: true, names: Object.fromEntries([...X.WAVETABLE_IDS.map(id => [id, X_TABLE(id)]), ['custom', 'Custom cycle']])}),
      h('p', {class: 'subtle', text: custom ? (v[X0 + '.cycle']?.name ?? 'No custom cycle yet') : X.WAVETABLES[v[X0 + '.table']]?.description ?? ''}),
      control(X0 + '.position'), control(X0 + '.tilt'), control(X0 + '.oddEven', {label: 'Odd/even balance'}),
      control(X0 + '.unison', {rebuild: true}), v[X0 + '.unison'] > 1 ? [control(X0 + '.unisonDetune'), control(X0 + '.unisonWidth')] : null,
      h('figure', {}, wave, h('figcaption', {class: 'subtle', text: 'Waveform (band-limited display)'})),
      h('figure', {}, spec, h('figcaption', {class: 'subtle', text: 'Harmonics 1–64'}))];
    nodes.push(cycleEditor(X0));
    return group('Wavetable', nodes);
  }
  function cycleEditor(X0) {
    const v = working.values, cycle = v[X0 + '.cycle'];
    const box = h('details', {class: 'ip-cycle', open: v[X0 + '.table'] === 'custom'}, h('summary', {text: 'Cycle editor and WAV import'}));
    const draw = canvas('Custom cycle: drag to draw. Arrow keys move the cursor; Up and Down change the sample.', 512, 140);
    draw.tabIndex = 0;
    let frame = 0, samples = cycle ? [...cycle.frames[0]] : null, cursor = 0;
    const paint = () => { if (samples) drawLine(draw, samples, {lo: -1.05, hi: 1.05}); };
    const save = () => {
      const frames = cycle ? cycle.frames.map((f, i) => i === frame ? samples : [...f]) : [samples];
      edit({[X0 + '.cycle']: X.validateCycle({format: X.CYCLE_FORMAT, name: cycle?.name ?? 'Drawn cycle', frames}), [X0 + '.table']: 'custom'}, {rebuild: false});
    };
    let last = null;
    const at = event => { const r = draw.getBoundingClientRect(); return {i: Math.round((event.clientX - r.left) / r.width * (samples.length - 1)), y: Math.max(-1, Math.min(1, 1 - 2 * (event.clientY - r.top) / r.height))}; };
    const stroke = event => {
      const p = at(event);
      const from = last ?? p, n = Math.abs(p.i - from.i);
      for (let k = 0; k <= n; k++) { const i = Math.max(0, Math.min(samples.length - 1, from.i + Math.sign(p.i - from.i) * k)); samples[i] = from.y + (p.y - from.y) * (n ? k / n : 1); }
      last = p; paint();
    };
    draw.addEventListener('pointerdown', event => { if (!samples) return; draw.setPointerCapture(event.pointerId); last = null; stroke(event); });
    draw.addEventListener('pointermove', event => { if (last) stroke(event); });
    draw.addEventListener('pointerup', () => { if (last) { last = null; save(); } });
    draw.addEventListener('keydown', event => {
      if (!samples) return;
      const step = samples.length / 32;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); cursor = (cursor + (event.key === 'ArrowLeft' ? -step : step) + samples.length) % samples.length; }
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        const d = event.key === 'ArrowUp' ? 0.05 : -0.05;
        for (let k = 0; k < step; k++) { const i = Math.floor(cursor + k) % samples.length; samples[i] = Math.max(-1, Math.min(1, samples[i] + d)); }
        paint(); save();
      }
    });
    const frames = h('input', {type: 'number', min: 1, max: X.CYCLE_LIMITS.frames, step: 1, value: 1, class: 'ip-num', id: nextId('frames')});
    const file = h('input', {type: 'file', accept: '.wav,audio/wav,audio/x-wav', hidden: true});
    file.addEventListener('change', run(async () => {
      const f = file.files[0]; file.value = '';
      if (!f) return;
      if (f.size > X.CYCLE_LIMITS.wavBytes) throw new Error('WAV files for cycles are limited to 1 MiB.');
      const decoded = X.decodeWav(new Uint8Array(await f.arrayBuffer()));
      const count = Math.max(1, Math.min(X.CYCLE_LIMITS.frames, frames.valueAsNumber || 1));
      const size = count > 4 ? 1024 : 2048;
      edit({[X0 + '.cycle']: X.cycleFromSamples(decoded.samples, {cycles: count, size, name: f.name.replace(/\.wav$/i, '').slice(0, 80)}), [X0 + '.table']: 'custom'}, {rebuild: true});
      notice('Imported ' + count + ' cycle' + (count > 1 ? 's' : '') + ' from ' + f.name + '.');
    }));
    const frameChoice = cycle && cycle.frames.length > 1 ? h('select', {'aria-label': 'Frame to draw', onchange: e => { frame = Number(e.target.value); samples = [...cycle.frames[frame]]; paint(); }},
      cycle.frames.map((_, i) => new Option('Frame ' + (i + 1), i))) : null;
    box.append(
      samples ? h('div', {}, frameChoice, draw, h('p', {class: 'subtle', text: samples.length + ' samples per frame; the engine band-limits every mip level.'}))
        : h('p', {class: 'subtle', text: 'Start from the current table or import a single-cycle WAV.'}),
      h('div', {class: 'buttons'},
        h('button', {type: 'button', text: 'Start from current table', disabled: working.values[X0 + '.table'] === 'custom', onclick: run(() =>
          edit({[X0 + '.cycle']: X.cycleFromTable(working.values[X0 + '.table'], working.values[X0 + '.position'], 512), [X0 + '.table']: 'custom'}, {rebuild: true}))}),
        h('label', {for: frames.id, text: 'Cycles in file'}), frames,
        h('button', {type: 'button', text: 'Import WAV…', onclick: () => file.click()}), file));
    queueMicrotask(paint);
    return box;
  }
  function additiveEditor(X0) {
    const v = working.values, spectrum = v[X0 + '.spectrum'];
    const rows = spectrum.partials.map(p => ({ratio: partialText(p), amplitude: p.amplitude, decay: p.decay}));
    const table = h('table', {class: 'ip-partials'}, h('caption', {class: 'subtle', text: 'Partials: ratio (3/2, 5) keeps exact provenance; cents (701.955c) is labelled as cents.'}),
      h('tr', {}, ['#', 'Ratio or cents', 'Amplitude', 'Decay (s)', 'Source', ''].map(t => h('th', {text: t}))));
    const inputs = rows.map((row, i) => {
      const r = h('input', {type: 'text', value: row.ratio, class: 'ip-num', 'aria-label': 'Ratio of partial ' + (i + 1)});
      const a = h('input', {type: 'number', min: 0, max: 1, step: 'any', value: fmt(row.amplitude, 6), class: 'ip-num', 'aria-label': 'Amplitude of partial ' + (i + 1)});
      const d = h('input', {type: 'number', min: 0, max: 60, step: 'any', value: fmt(row.decay, 6), class: 'ip-num', 'aria-label': 'Decay of partial ' + (i + 1)});
      const p = spectrum.partials[i].provenance;
      table.append(h('tr', {}, h('td', {text: String(i + 1)}), h('td', {}, r), h('td', {}, a), h('td', {}, d), h('td', {class: 'subtle', text: p?.kind === 'exact' ? 'exact ' + p.text : p?.kind ?? 'user'}),
        h('td', {}, h('button', {type: 'button', text: 'Remove', 'aria-label': 'Remove partial ' + (i + 1), disabled: rows.length < 2, onclick: () => saveRows(rows.filter((_, k) => k !== i))}))));
      return () => ({ratio: r.value, amplitude: a.valueAsNumber, decay: d.valueAsNumber || 0});
    });
    const saveRows = list => {
      try { edit({[X0 + '.spectrum']: spectrumFromRows(list, spectrum.method === 'JI partials' ? 'JI partials' : 'User partials')}, {rebuild: true}); }
      catch (error) { notice('Partials: ' + error.message, true); }
    };
    const target = canvas('Target partial amplitudes (solid) and measured levels (dashed)', 512, 100);
    const measuredText = h('p', {class: 'subtle', 'aria-live': 'polite'});
    live(target, () => {
      const s = working.values[X0 + '.spectrum'];
      if (s) drawStems(target, s.partials.map(p => ({x: p.ratio, y: p.amplitude / Math.max(...s.partials.map(q => q.amplitude))})), {xMax: Math.max(...s.partials.map(p => p.ratio)) * 1.1});
    });
    const measure = run(async () => {
      measuredText.textContent = 'Rendering…';
      const result = await measureSource(X0);
      const s = working.values[X0 + '.spectrum'], xMax = Math.max(...s.partials.map(p => p.ratio)) * 1.1;
      drawStems(target, s.partials.map(p => ({x: p.ratio, y: p.amplitude / Math.max(...s.partials.map(q => q.amplitude))})), {xMax});
      drawStems(target, result.map(r => ({x: r.ratio, y: 10 ** (r.measuredDb / 20)})), {xMax, clear: false, dash: [3, 3], offset: 3});
      measuredText.textContent = 'Measured at 220 Hz (filter, drive and effects bypassed): ' + result.map(r => r.text + ' ' + fmt(r.measuredDb, 3) + ' dB (target ' + fmt(r.targetDb, 3) + ')').join(' · ');
    });
    return group('Additive spectrum', table,
      h('div', {class: 'buttons'},
        h('button', {type: 'button', text: 'Apply partials', onclick: () => saveRows(inputs.map(read => read()))}),
        h('button', {type: 'button', text: 'Add partial', disabled: rows.length >= X.HYBRID_LIMITS.partials, onclick: () => {
          const next = Math.round(Math.max(...spectrum.partials.map(p => p.ratio))) + 1;
          saveRows([...inputs.map(read => read()), {ratio: String(next), amplitude: 0.1, decay: 0}]);
        }})),
      control(X0 + '.tilt', {label: 'Spectral tilt (live)'}),
      h('div', {class: 'buttons'},
        h('button', {type: 'button', text: v[X0 + '.spectrumB'] ? 'Remove morph target' : 'Add morph target (copy of these partials)', onclick: () =>
          edit({[X0 + '.spectrumB']: v[X0 + '.spectrumB'] ? null : spectrum, [X0 + '.morph']: 0}, {rebuild: true})})),
      v[X0 + '.spectrumB'] ? [h('p', {class: 'subtle', text: 'Morph target: ' + v[X0 + '.spectrumB'].partials.map(partialText).join(' ')}), control(X0 + '.morph')] : null,
      h('figure', {}, target, h('figcaption', {class: 'subtle', text: 'Target vs measured (log ratio axis)'})),
      h('button', {type: 'button', text: 'Measure rendered spectrum', onclick: measure}), measuredText);
  }
  /** Render source X alone at 220 Hz offline and read the level of each target partial (dB re the strongest). */
  async function measureSource(X0) {
    const v = working.values, other = X0 === 'a' ? 'b' : 'a';
    const values = {...v, [other + '.mode']: 'off', 'sub.level': 0, 'noise.level': 0, 'filter.mode': 'off', 'drive.amount': 0, 'fx.drive': 0,
      'fx.chorus.mix': 0, 'fx.delay.mix': 0, 'fx.reverb.mix': 0, routes: [], [X0 + '.cents']: 0, [X0 + '.unison']: '1', [X0 + '.pan']: 0, 'amp.attack': 0.005, 'amp.sustain': 1};
    const inst = S.instantiate({definition: working.definition, values}, {instanceId: 'measure'});
    const SR = 48000, ctx = new OfflineAudioContext(2, SR, SR);
    const engine = createXenAudioEngine({createContext: () => offlineAdapter(ctx), maxVoices: 4, outputLimiter: false});
    await engine.prepare(); await engine.prepareInstruments([inst]);
    engine.scheduleInstrumentVoices([{voiceId: 'm', instrument: inst, frequencyHz: 220, onsetAudioSeconds: 0.01, releaseAudioSeconds: 0.98, dynamic: 0.28}], {groupId: 'measure'});
    const buffer = await ctx.startRendering(), l = buffer.getChannelData(0), r = buffer.getChannelData(1);
    const pcm = Float32Array.from(l, (x, i) => (x + r[i]) / 2), n = 16384, p = powerSpectrum(pcm, 12000, n);
    const s = v[X0 + '.spectrum'], ratio0 = v[X0 + '.ratio'];
    const levels = s.partials.map(q => {
      const bin = 220 * ratio0 * q.ratio * n / SR; let peak = 0;
      for (let k = Math.max(1, Math.floor(bin) - 3); k <= Math.ceil(bin) + 3 && k < p.length; k++) peak = Math.max(peak, p[k]);
      return Math.sqrt(peak);
    });
    const top = Math.max(1e-12, ...levels), ampTop = Math.max(...s.partials.map(q => q.amplitude));
    return s.partials.map((q, i) => ({ratio: q.ratio, text: partialText(q), measuredDb: db(Math.max(1e-6, levels[i] / top)), targetDb: q.amplitude > 0 ? db(q.amplitude / ampTop) : -Infinity}));
  }
  function pmEditor(X0) {
    const v = working.values, alg = v[X0 + '.pm.algorithm'];
    const ops = [1, 2, 3, 4].filter(n => pmStages(alg).flat(2).includes(n));
    return group('Phase modulation', control(X0 + '.pm.algorithm', {rebuild: true}), pmDiagram(alg, v, X0),
      control(X0 + '.pm.oversample', {label: '2× oversampling (more cost, less aliasing at high index)'}),
      ops.map(n => h('details', {class: 'ip-op', open: n === ops[0]}, h('summary', {text: 'Operator ' + n + ' · ratio ' + fmt(v[X0 + '.pm.op' + n + '.ratio'], 5) + (v[X0 + '.pm.op' + n + '.feedback'] > 0 ? ' · feedback' : '')}),
        ['ratio', 'level', 'index', 'feedback', 'attack', 'decay', 'sustain', 'release'].map(k => control(X0 + '.pm.op' + n + '.' + k, {rebuild: k === 'feedback'})))),
      h('p', {class: 'subtle', text: 'Feedback is bounded by the engine; index above about 4 with high operator ratios brightens quickly (see cost and alias notes in the acceptance record).'}));
  }
  function envelope(prefix, title) {
    return group(title, ['attack', 'attackCurve', 'decay', 'decayCurve', 'sustain', 'release', 'releaseCurve'].map(k => control(prefix + '.' + k)));
  }
  function editFilter() {
    return [group('Filter', control('filter.mode', {rebuild: true}), working.values['filter.mode'] === 'off' ? null :
      [control('filter.cutoff'), control('filter.resonance'), control('filter.keyTrack', {label: 'Key tracking (1 follows the note exactly)'}),
        control('filter.trackReference', {label: 'Tracking reference pitch'}), control('filter.envAmount', {label: 'Filter envelope amount'})]),
    group('Drive', control('drive.amount'), control('drive.oversample')),
    envelope('amp', 'Amp envelope'), envelope('fenv', 'Filter envelope'), envelope('menv', 'Mod envelope')];
  }
  function editEffects() {
    const v = working.values;
    return [group('Drive', control('fx.drive')),
      group('Chorus', control('fx.chorus.mix'), v['fx.chorus.mix'] > 0 ? [control('fx.chorus.rate'), control('fx.chorus.depth')] : null),
      group('Delay', control('fx.delay.mix', {rebuild: true}), v['fx.delay.mix'] > 0 ? [control('fx.delay.sync', {label: 'Tempo sync (beats)', rebuild: true}),
        v['fx.delay.sync'] === 'off' ? control('fx.delay.time') : h('p', {class: 'subtle', text: 'Follows the project tempo map at each note onset.'}),
        control('fx.delay.feedback'), control('fx.delay.damping'), control('fx.delay.pingPong')] : null),
      group('Reverb', control('fx.reverb.mix', {rebuild: true}), v['fx.reverb.mix'] > 0 ? [control('fx.reverb.size'), control('fx.reverb.damping'), control('fx.reverb.preDelay')] : null),
      group('Output', control('fx.trim'), control('output.level'), control('nyquist.start'), control('nyquist.end')),
      live(h('p', {class: 'subtle'}), node => { node.textContent = 'Effects cost ' + fmt(X.fxCost(working.values)) + ' OVE per instrument; tail ' + fmt(X.hybridTail(working.values)) + ' s.'; })];
  }
  function editModulation() {
    const v = working.values, routes = v.routes ?? [];
    const macros = h('div', {class: 'ip-macros'}, [0, 1, 2, 3].map(i => {
      const id = nextId('macro');
      const name = h('input', {type: 'text', id, maxLength: X.HYBRID_LIMITS.macroName, value: v.macros?.[i] ?? '', placeholder: 'Macro ' + (i + 1)});
      name.addEventListener('change', () => { const names = [0, 1, 2, 3].map(k => v.macros?.[k] ?? ''); names[i] = name.value.trim(); edit({macros: names}); });
      return h('div', {class: 'ip-control'}, h('label', {for: id, class: 'ip-label', text: 'Macro ' + (i + 1) + ' name'}), name, control('macro' + (i + 1), {label: 'Macro ' + (i + 1) + ' value', unit: ''}));
    }));
    const lfo = n => group('LFO ' + n, ['shape', 'rate', 'sync', 'mode', 'phase', 'fadeIn'].map(k => control('lfo' + n + '.' + k, {
      label: {mode: 'Mode (voice restarts per note; global follows the project clock)', sync: 'Tempo sync (beats)'}[k]})));
    const sources = X.HYBRID_SOURCES, dests = X.HYBRID_DESTINATIONS.map(d => d.id);
    const setRoutes = list => { try { X.validateRoutes(list); edit({routes: list}, {rebuild: true}); } catch (error) { notice('Routes: ' + error.message, true); } };
    const table = h('table', {class: 'ip-routes'}, h('caption', {class: 'subtle', text: routes.length + ' of ' + X.HYBRID_LIMITS.routes + ' routes. Depth is shown at the destination in destination units.'}),
      h('tr', {}, ['Source', 'Destination', 'Depth', 'Polarity', ''].map(t => h('th', {text: t}))));
    routes.forEach((route, i) => {
      const dest = X.HYBRID_DESTINATIONS.find(d => d.id === route.destination);
      const src = h('select', {'aria-label': 'Source of route ' + (i + 1)}, sources.map(s => new Option(s.startsWith('macro') ? (v.macros?.[Number(s.slice(5)) - 1] || X.SOURCE_LABELS[s]) : X.SOURCE_LABELS[s], s)));
      src.value = route.source;
      const dst = h('select', {'aria-label': 'Destination of route ' + (i + 1)}, dests.map(d => new Option(X.DESTINATION_LABELS[d], d)));
      dst.value = route.destination;
      const amount = h('input', {type: 'number', step: 'any', min: -dest.bound, max: dest.bound, value: fmt(route.amount, 6), class: 'ip-num', 'aria-label': 'Depth of route ' + (i + 1) + ' in ' + (X.DESTINATION_UNITS[dest.unit] || dest.unit)});
      const pol = h('select', {'aria-label': 'Polarity of route ' + (i + 1)}, X.POLARITIES.map(p => new Option(p, p)));
      pol.value = route.polarity ?? 'natural';
      const update = patch => setRoutes(routes.map((r, k) => k === i ? {...r, ...patch} : r));
      src.addEventListener('change', () => update({source: src.value}));
      dst.addEventListener('change', () => { const b = X.HYBRID_DESTINATIONS.find(d => d.id === dst.value).bound; update({destination: dst.value, amount: Math.max(-b, Math.min(b, route.amount))}); });
      amount.addEventListener('change', () => Number.isFinite(amount.valueAsNumber) && update({amount: amount.valueAsNumber}));
      pol.addEventListener('change', () => update({polarity: pol.value}));
      table.append(h('tr', {}, h('td', {}, src), h('td', {}, dst), h('td', {}, amount, h('span', {class: 'subtle', text: ' ' + (X.DESTINATION_UNITS[dest.unit] ?? '')})), h('td', {}, pol),
        h('td', {}, h('button', {type: 'button', text: 'Remove', 'aria-label': 'Remove route ' + (i + 1), onclick: () => setRoutes(routes.filter((_, k) => k !== i))}))));
    });
    // Click/tap route picker: choose a source, then a destination.
    let pending = null;
    const picker = h('div', {class: 'ip-route-picker'});
    const drawPicker = () => picker.replaceChildren(...[
      h('p', {class: 'subtle', text: pending ? 'Now choose a destination for ' + X.SOURCE_LABELS[pending] + '.' : 'Add a route: choose a source, then a destination.'}),
      h('div', {class: 'ip-chips', role: 'group', 'aria-label': 'Route source'}, sources.map(s => h('button', {type: 'button', 'aria-pressed': String(pending === s), text: s.startsWith('macro') ? (v.macros?.[Number(s.slice(5)) - 1] || X.SOURCE_LABELS[s]) : X.SOURCE_LABELS[s],
        disabled: routes.length >= X.HYBRID_LIMITS.routes, onclick: () => { pending = s; drawPicker(); }}))),
      pending ? h('div', {class: 'ip-chips', role: 'group', 'aria-label': 'Route destination'}, X.HYBRID_DESTINATIONS.map(d => h('button', {type: 'button', text: X.DESTINATION_LABELS[d.id], onclick: () => {
        const amount = {cents: 100, dB: -6, octaves: 1, factor: 1}[d.unit] ?? 0.25;
        setRoutes([...routes, {source: pending, destination: d.id, amount, polarity: 'natural'}]);
      }}))) : null].filter(Boolean));
    drawPicker();
    return [group('Macros', macros), lfo(1), lfo(2), group('Sample and hold (seeded per voice)', control('sh.rate'), control('sh.sync', {label: 'Tempo sync (beats)'}), control('sh.smooth')),
      group('Modulation matrix', table, picker)];
  }

  // ---- Library -------------------------------------------------------------------------------------------
  function download(name, text) {
    const url = URL.createObjectURL(new Blob([text], {type: 'application/json'}));
    const a = h('a', {href: url, download: name});
    globalThis.document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function renderLibrary() {
    const pane = panes.library;
    const own = working?.presetId?.startsWith('user.') ? library.user.find(p => p.presetId === working.presetId) : null;
    const name = h('input', {type: 'text', id: 'instrument-save-name', maxLength: L.LIBRARY_LIMITS.name, value: working?.name ?? '', required: true});
    const families = [...new Set([...X.HYBRID_FAMILIES.filter(f => f !== 'Init' && f !== 'Reference'), 'User'])];
    const category = h('select', {id: 'instrument-save-category'}, families.map(f => new Option(f, f)));
    category.value = entryOf(working?.presetId)?.family && families.includes(entryOf(working.presetId).family) ? entryOf(working.presetId).family : 'User';
    const file = h('input', {type: 'file', accept: '.json,application/json', hidden: true, id: 'instrument-import-file'});
    file.addEventListener('change', run(async () => {
      const f = file.files[0]; file.value = '';
      if (!f) return;
      if (f.size > L.LIBRARY_LIMITS.fileBytes) throw new Error('Patch files are limited to 1 MiB.');
      const r = L.importPatch(library, await f.text());
      library = r.library; saveLibrary(); notice('Imported ' + r.preset.name + ' into My patches.');
      sync(current(), ids()); choose(r.preset.presetId); selectTab('library');
    }));
    const values = working?.values;
    const saveAs = run(() => {
      if (!values) throw new Error('Choose an instrument with parameters first.');
      const r = L.saveAs(library, {name: name.value, definition: working.definition, values}, {name: name.value, category: category.value,
        tags: working.preset?.tags ?? [], description: working.preset?.description ?? ''});
      library = L.setDraft(r.library, null); saveLibrary();
      notice('Saved ' + r.preset.name + ' to My patches.');
      sync(current(), ids()); choose(r.preset.presetId); selectTab('library');
    });
    const draft = library.draft;
    pane.replaceChildren(...[
      group('Save', h('div', {class: 'ip-row'}, h('label', {for: name.id, text: 'Name'}), name), h('div', {class: 'ip-row'}, h('label', {for: category.id, text: 'Family'}), category),
        h('div', {class: 'buttons'}, h('button', {type: 'button', id: 'instrument-save-as', text: 'Save As new patch', onclick: saveAs, disabled: !values}),
          own ? h('button', {type: 'button', text: 'Save over ' + own.name, onclick: run(() => { library = L.setDraft(L.overwrite(library, own.presetId, {definition: working.definition, values}).library, null); saveLibrary(); working.baseValues = values; notice('Saved ' + own.name + '.'); render(); })}) : null)),
      own ? group('This patch', h('div', {class: 'buttons'},
        h('button', {type: 'button', text: 'Rename to the name above', onclick: run(() => { library = L.renamePatch(library, own.presetId, name.value).library; saveLibrary(); working.name = name.value.trim(); sync(current(), ids()); render(); })}),
        h('button', {type: 'button', text: 'Duplicate', onclick: run(() => { const r = L.duplicatePatch(library, own); library = r.library; saveLibrary(); sync(current(), ids()); choose(r.preset.presetId); })}),
        h('button', {type: 'button', text: 'Delete from My patches', onclick: run(() => {
          if (!globalThis.confirm('Delete ' + own.name + ' from My patches? Projects that use it keep their own copy.')) return;
          library = L.deletePatch(library, own.presetId); saveLibrary(); sync(current(), ids()); choice.value = 'default'; load('default', {quiet: true});
        })})) ) : null,
      group('Files', h('div', {class: 'buttons'},
        h('button', {type: 'button', id: 'instrument-export', text: 'Export patch file', disabled: !values, onclick: run(() => {
          const preset = L.userPreset({presetId: 'export', name: working.name, category: category.value, tags: working.preset?.tags ?? [], description: working.preset?.description ?? '', definition: working.definition, values});
          download(L.patchFileName(preset), L.exportPatch(preset));
        })}),
        h('button', {type: 'button', id: 'instrument-import', text: 'Import patch file…', onclick: () => file.click()}), file),
        h('p', {class: 'subtle', text: 'Patch files (' + L.PATCH_FORMAT + ') hold one instrument and are validated before they join My patches. My patches stay in this browser (' + library.user.length + ' of ' + L.LIBRARY_LIMITS.user + ').'})),
      group('Draft', draft ? [h('p', {text: 'Unsaved edits of ' + draft.name + (draft.savedAt ? ' from ' + new Date(draft.savedAt).toLocaleString() : '') + '.'}),
        h('div', {class: 'buttons'}, h('button', {type: 'button', id: 'instrument-restore-draft', text: 'Restore draft', onclick: () => { sync(current(), ids()); choice.value = 'draft'; load('draft', {quiet: true}); selectTab('play'); }}),
          h('button', {type: 'button', text: 'Discard draft', onclick: () => { library = L.setDraft(library, null); saveLibrary(); sync(current(), ids()); renderLibrary(); }}))]
        : h('p', {class: 'subtle', text: 'Edits that are not applied or saved are kept here automatically.'}))].filter(Boolean));
  }

  // ---- Resizing ------------------------------------------------------------------------------------------
  const handle = $('instrument-resize');
  const setWidth = w => {
    const width = Math.round(Math.max(300, Math.min(Math.min(760, innerWidth - 240), w)));
    globalThis.document.documentElement.style.setProperty('--instrument-width', width + 'px');
    handle.setAttribute('aria-valuenow', String(width));
    try { storage()?.setItem(WIDTH_KEY, String(width)); } catch {}
  };
  handle.setAttribute('aria-valuemin', '300'); handle.setAttribute('aria-valuemax', '760');
  setWidth(Number(storage()?.getItem(WIDTH_KEY)) || 400);
  handle.addEventListener('pointerdown', event => {
    handle.setPointerCapture(event.pointerId);
    const move = e => setWidth(innerWidth - e.clientX);
    const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up);
  });
  handle.addEventListener('keydown', event => {
    const now = Number(handle.getAttribute('aria-valuenow'));
    const d = {ArrowLeft: 20, ArrowRight: -20, Home: 760, End: -760}[event.key];
    if (d) { event.preventDefault(); setWidth(now + d); }
  });

  // ---- Wiring ----------------------------------------------------------------------------------------------
  for (const name of Object.keys(panes)) {
    const button = $('instrument-tab-' + name);
    button.addEventListener('click', () => selectTab(name));
    button.addEventListener('keydown', event => {
      const order = Object.keys(panes), i = order.indexOf(tab);
      const n = order.length, next = {ArrowRight: order[(i + 1) % n], ArrowLeft: order[(i + n - 1) % n], Home: order[0], End: order[n - 1]}[event.key];
      if (next) { event.preventDefault(); selectTab(next, true); }
    });
  }
  previewMode.replaceChildren(...PREVIEW_MODES.map(([v, text]) => new Option(text, v)));
  choice.addEventListener('change', run(() => load(choice.value)));
  $('sound-apply').addEventListener('click', run(() => apply(false)));
  $('instrument-apply-default').addEventListener('click', run(() => apply(true)));
  $('sound-preview').addEventListener('click', run(() => preview()));
  $('instrument-stop').addEventListener('click', stopPreview);
  picker.addEventListener('toggle', () => { if (picker.open) render(); else stopPreview(); });
  picker.addEventListener('keydown', event => { if (event.key === 'Escape' && picker.open) { picker.open = false; picker.querySelector('summary').focus(); } });
  selectTab('browse');

  return {sync, stopPreview, previewTrack, working: () => working,
    /** Every sound there is to choose: {preset, family}. A person's own have the family 'User'. */ sounds: entries};
}
