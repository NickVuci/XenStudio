import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../../../packages/xen-audio/xensound/index.mjs';
import * as S from '../../../packages/xen-audio/sound/index.mjs';
import * as L from '../instrument-library.mjs';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {getItem: k => data.has(k) ? data.get(k) : null, setItem: (k, v) => { data.set(k, String(v)); }, data};
}
const factory = X.HYBRID_BANK.map(entry => ({preset: entry.preset, family: entry.family, factory: true}));
const bass = X.HYBRID_PRESETS.find(p => p.presetId === 'xss.satin-sub') ?? X.HYBRID_PRESETS[1];

test('Save As, rename, duplicate, overwrite and delete keep the local bank consistent', () => {
  let lib = L.emptyLibrary();
  const instance = S.instantiate(bass, {instanceId: 'i1', name: 'My bass'});
  let r = L.saveAs(lib, instance, {name: 'My bass', category: 'Bass', tags: ['warm']});
  lib = r.library;
  assert.equal(r.preset.presetId, 'user.my-bass');
  assert.deepEqual(r.preset.values, instance.values);
  r = L.saveAs(lib, instance, {name: 'My bass'});
  assert.equal(r.preset.presetId, 'user.my-bass-2');
  lib = r.library;
  lib = L.renamePatch(lib, 'user.my-bass-2', 'Second').library;
  assert.equal(lib.user[1].name, 'Second');
  lib = L.duplicatePatch(lib, lib.user[1]).library;
  assert.equal(lib.user[2].name, 'Second copy');
  const brighter = S.editInstance(instance, {'filter.cutoff': 4000});
  lib = L.overwrite(lib, 'user.my-bass', brighter).library;
  assert.equal(lib.user[0].values['filter.cutoff'], 4000);
  assert.throws(() => L.overwrite(lib, bass.presetId, brighter), /own patches/);
  lib = L.toggleFavorite(lib, 'user.my-bass');
  lib = L.touchRecent(lib, 'user.my-bass');
  lib = L.deletePatch(lib, 'user.my-bass');
  assert.equal(lib.user.length, 2);
  assert.ok(!lib.favorites.includes('user.my-bass') && !lib.recents.includes('user.my-bass'), 'deleting forgets favourite and recent');
  assert.throws(() => L.renamePatch(lib, 'user.my-bass-2', ''), /Name is required/);
});

test('patch files round-trip and refuse unknown formats, definitions and values', () => {
  const text = L.exportPatch(bass);
  assert.equal(JSON.parse(text).format, L.PATCH_FORMAT);
  const {library, preset} = L.importPatch(L.emptyLibrary(), text);
  assert.deepEqual(preset.values, bass.values);
  assert.equal(preset.name, bass.name);
  assert.equal(library.user.length, 1);
  assert.equal(L.patchFileName(preset).endsWith('.xspatch.json'), true);
  const raw = JSON.parse(text);
  assert.throws(() => L.importPatch(L.emptyLibrary(), JSON.stringify({...raw, format: 'xs-patch-9'})), /Unsupported patch format/);
  assert.throws(() => L.importPatch(L.emptyLibrary(), JSON.stringify({...raw, preset: {...raw.preset, definition: {id: 'xs.future', version: 1}}})), /does not have the instrument definition/);
  assert.throws(() => L.importPatch(L.emptyLibrary(), JSON.stringify({...raw, preset: {...raw.preset, values: {...raw.preset.values, 'filter.cutoff': -5}}})));
  assert.throws(() => L.importPatch(L.emptyLibrary(), JSON.stringify({...raw, preset: {...raw.preset, extra: 1}})), /Unknown patch field/);
  assert.throws(() => L.importPatch(L.emptyLibrary(), '{'), /not valid JSON/);
  assert.throws(() => L.importPatch(L.emptyLibrary(), ' '.repeat(L.LIBRARY_LIMITS.fileBytes + 1)), /larger than/);
});

test('storage round-trips, drops damaged entries and reports quota errors', () => {
  const storage = memoryStorage();
  let lib = L.saveAs(L.emptyLibrary(), bass, {name: 'Kept'}).library;
  lib = L.setDraft(lib, {basePresetId: bass.presetId, instanceId: 'i2', name: 'Draft', definition: bass.definition, values: {...bass.values, 'amp.release': 0.9}, savedAt: 5});
  lib = L.touchRecent(L.toggleFavorite(lib, bass.presetId), bass.presetId);
  assert.equal(L.writeLibrary(storage, lib), null);
  const back = L.readLibrary(storage);
  assert.deepEqual(back.problems, []);
  assert.deepEqual(JSON.parse(JSON.stringify(back.library)), JSON.parse(JSON.stringify(lib)));
  assert.equal(back.library.draft.values['amp.release'], 0.9);

  const damaged = JSON.parse(storage.getItem(L.LIBRARY_STORAGE_KEY));
  damaged.user.push({presetId: 'user.bad', name: 'Bad', category: 'User', definition: {id: 'xs.hybrid', version: 1}, values: {'filter.cutoff': 'loud'}});
  damaged.user.push({presetId: 'xss.not-user', name: 'Spoof', category: 'User', definition: bass.definition, values: bass.values});
  const reread = L.readLibrary(memoryStorage({[L.LIBRARY_STORAGE_KEY]: JSON.stringify(damaged)}));
  assert.equal(reread.library.user.length, 1);
  assert.equal(reread.problems.length, 2);
  assert.equal(L.readLibrary(memoryStorage({[L.LIBRARY_STORAGE_KEY]: 'nope'})).library.user.length, 0);
  const full = {setItem() { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; }};
  assert.match(L.writeLibrary(full, lib), /QuotaExceededError/);
});

test('search filters by scope, family and every query word; recents keep most-recent order', () => {
  let lib = L.emptyLibrary();
  const [a, b] = [X.HYBRID_PRESETS[3], X.HYBRID_PRESETS[40]];
  lib = L.touchRecent(L.touchRecent(lib, a.presetId), b.presetId);
  lib = L.toggleFavorite(lib, a.presetId);
  const own = L.saveAs(lib, bass, {name: 'Own bass', category: 'Bass'});
  lib = own.library;
  const entries = [...factory, ...L.userEntries(lib)];
  assert.equal(L.searchPresets(entries, {library: lib}).length, X.HYBRID_BANK.length + 1);
  assert.deepEqual(L.searchPresets(entries, {scope: 'recent', library: lib}).map(e => e.preset.presetId), [b.presetId, a.presetId]);
  assert.deepEqual(L.searchPresets(entries, {scope: 'favorites', library: lib}).map(e => e.preset.presetId), [a.presetId]);
  assert.deepEqual(L.searchPresets(entries, {scope: 'user', library: lib}).map(e => e.preset.presetId), [own.preset.presetId]);
  const bassFamily = L.searchPresets(entries, {family: 'Bass', library: lib});
  assert.ok(bassFamily.length >= 8 && bassFamily.every(e => e.family === 'Bass'));
  const query = L.searchPresets(entries, {query: 'BELL 13edt', library: lib});
  assert.ok(query.length >= 1 && query.every(e => /bell/i.test(JSON.stringify(e.preset.tags) + e.preset.name + e.preset.description)));
  assert.throws(() => L.searchPresets(entries, {scope: 'nope'}), /Unknown scope/);
  for (let i = 0; i < 30; i++) lib = L.touchRecent(lib, X.HYBRID_PRESETS[i].presetId);
  assert.equal(lib.recents.length, L.LIBRARY_LIMITS.recents);
  assert.equal(lib.recents[0], X.HYBRID_PRESETS[29].presetId);
});
