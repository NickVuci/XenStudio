// XenSound Studio — the local instrument library (pure; storage is injected).
//
// The library holds the user's own patches (a local bank), favourites, recently used presets and one
// protected draft (unsaved edits survive a reload or an accidental close). It never touches projects:
// a project stores complete instrument snapshots (D-006), so editing or deleting a library patch never
// changes music that already uses it.
//
// Patch files ("xs-patch-1") carry one preset: name, category, tags, description, the definition
// reference and the complete values. Import validates against the definitions this build has, so an
// unknown engine or an out-of-range value is refused with a message rather than stored.
import * as S from '../../packages/xen-audio/sound/index.mjs';

export const PATCH_FORMAT = 'xs-patch-1';
export const LIBRARY_FORMAT = 'xen-instrument-library-1';
export const LIBRARY_STORAGE_KEY = 'xen-workstation-instrument-library-v1';
export const LIBRARY_LIMITS = Object.freeze({user: 200, favorites: 400, recents: 20, fileBytes: 1 << 20, name: 80, description: 400, tags: 12});
export const SCOPES = Object.freeze(['all', 'favorites', 'recent', 'user', 'factory']);

const freeze = Object.freeze;

export function emptyLibrary() {
  return freeze({format: LIBRARY_FORMAT, user: freeze([]), favorites: freeze([]), recents: freeze([]), draft: null});
}

function cleanText(value, max, field) {
  if (typeof value !== 'string') throw new TypeError(field + ' must be text.');
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (!text) throw new RangeError(field + ' is required.');
  if (text.length > max) throw new RangeError(field + ' is longer than ' + max + ' characters.');
  return text;
}

/** A user preset from instance-like data; validated and frozen. */
export function userPreset({presetId, name, category = 'User', tags = [], description = '', definition, values}) {
  if (!Array.isArray(tags) || tags.length > LIBRARY_LIMITS.tags) throw new RangeError('At most ' + LIBRARY_LIMITS.tags + ' tags.');
  return S.validatePreset({presetId, name: cleanText(name, LIBRARY_LIMITS.name, 'Name'),
    category: cleanText(category, LIBRARY_LIMITS.name, 'Category'),
    tags: tags.map(tag => cleanText(String(tag), 40, 'Tag')),
    description: typeof description === 'string' ? description.trim().slice(0, LIBRARY_LIMITS.description) : '',
    definition, values});
}

/** A fresh user preset id not used in the library. */
export function nextUserId(library, name = 'patch') {
  const stem = 'user.' + (String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'patch');
  const taken = new Set(library.user.map(p => p.presetId));
  if (!taken.has(stem)) return stem;
  let n = 2;
  while (taken.has(stem + '-' + n)) n++;
  return stem + '-' + n;
}

function withUser(library, user) {
  if (user.length > LIBRARY_LIMITS.user) throw new RangeError('The local bank holds at most ' + LIBRARY_LIMITS.user + ' patches.');
  const ids = new Set(user.map(p => p.presetId));
  return freeze({...library, user: freeze(user), favorites: freeze(library.favorites.filter(id => !id.startsWith('user.') || ids.has(id))),
    recents: freeze(library.recents.filter(id => !id.startsWith('user.') || ids.has(id)))});
}

/** Save values as a new user patch ("Save As"). Returns {library, preset}. */
export function saveAs(library, source, meta = {}) {
  const name = meta.name ?? source.name;
  const preset = userPreset({...meta, presetId: nextUserId(library, name), name, definition: source.definition, values: source.values});
  return {library: withUser(library, [...library.user, preset]), preset};
}
/** Overwrite an existing user patch's values (and optionally its metadata). */
export function overwrite(library, presetId, source, meta = {}) {
  const old = library.user.find(p => p.presetId === presetId);
  if (!old) throw new RangeError('Only your own patches can be overwritten; use Save As.');
  const preset = userPreset({...old, ...meta, presetId, definition: source.definition, values: source.values});
  return {library: withUser(library, library.user.map(p => p.presetId === presetId ? preset : p)), preset};
}
export function renamePatch(library, presetId, name) {
  const old = library.user.find(p => p.presetId === presetId);
  if (!old) throw new RangeError('Only your own patches can be renamed.');
  const preset = userPreset({...old, name});
  return {library: withUser(library, library.user.map(p => p.presetId === presetId ? preset : p)), preset};
}
export function duplicatePatch(library, source) {
  return saveAs(library, source, {name: (source.name + ' copy').slice(0, LIBRARY_LIMITS.name), category: source.category === 'Init' ? 'User' : source.category,
    tags: source.tags ?? [], description: source.description ?? ''});
}
export function deletePatch(library, presetId) {
  if (!library.user.some(p => p.presetId === presetId)) throw new RangeError('Only your own patches can be deleted.');
  return withUser(library, library.user.filter(p => p.presetId !== presetId));
}

export function isFavorite(library, presetId) { return library.favorites.includes(presetId); }
export function toggleFavorite(library, presetId) {
  const favorites = isFavorite(library, presetId) ? library.favorites.filter(id => id !== presetId)
    : [...library.favorites, presetId].slice(-LIBRARY_LIMITS.favorites);
  return freeze({...library, favorites: freeze(favorites)});
}
/** Most recent first, deduplicated, bounded. */
export function touchRecent(library, presetId) {
  return freeze({...library, recents: freeze([presetId, ...library.recents.filter(id => id !== presetId)].slice(0, LIBRARY_LIMITS.recents))});
}

/** Protect unsaved edits: one draft {basePresetId, instanceId, name, definition, values, savedAt}. */
export function setDraft(library, draft) {
  if (draft === null) return freeze({...library, draft: null});
  const preset = S.validatePreset({presetId: 'draft', name: draft.name || 'Draft', category: 'Draft', definition: draft.definition, values: draft.values});
  return freeze({...library, draft: freeze({basePresetId: draft.basePresetId ?? null, instanceId: draft.instanceId ?? null,
    name: preset.name, definition: preset.definition, values: preset.values, savedAt: Number(draft.savedAt) || 0})});
}

/** Patch file text for one preset (stable key order, two-space indentation). */
export function exportPatch(preset) {
  return JSON.stringify({format: PATCH_FORMAT, preset: {name: preset.name, category: preset.category, tags: [...preset.tags],
    description: preset.description, definition: {...preset.definition}, values: preset.values}}, null, 2) + '\n';
}
export function patchFileName(preset) {
  return (preset.name.replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-') || 'patch') + '.xspatch.json';
}

/** Parse and validate a patch file, then add it to the local bank. Returns {library, preset}. */
export function importPatch(library, text) {
  if (typeof text !== 'string') throw new TypeError('Patch file must be text.');
  if (text.length > LIBRARY_LIMITS.fileBytes) throw new RangeError('Patch file is larger than 1 MiB.');
  let raw;
  try { raw = JSON.parse(text); } catch { throw new SyntaxError('Patch file is not valid JSON.'); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('Patch file must be an object.');
  if (raw.format !== PATCH_FORMAT) throw new RangeError('Unsupported patch format ' + JSON.stringify(raw.format) + '; expected ' + PATCH_FORMAT + '.');
  const p = raw.preset;
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new TypeError('Patch file has no preset.');
  for (const k of Object.keys(p)) if (!['name', 'category', 'tags', 'description', 'definition', 'values'].includes(k)) throw new RangeError('Unknown patch field ' + k + '.');
  if (!p.definition || typeof p.definition !== 'object') throw new TypeError('Patch file has no definition reference.');
  try { S.getDefinition(p.definition.id, p.definition.version); }
  catch { throw new RangeError('This build does not have the instrument definition ' + p.definition.id + '@' + p.definition.version + '.'); }
  if (!p.values || typeof p.values !== 'object' || Array.isArray(p.values)) throw new TypeError('Patch file has no values.');
  return saveAs(library, {name: p.name, definition: p.definition, values: p.values},
    {name: p.name, category: p.category ?? 'User', tags: p.tags ?? [], description: p.description ?? ''});
}

/** Read the stored library; damaged entries are dropped and reported, never thrown. */
export function readLibrary(storage) {
  const problems = [];
  let raw = null;
  try { raw = JSON.parse(storage?.getItem(LIBRARY_STORAGE_KEY) ?? 'null'); } catch { problems.push('The stored library could not be read; starting empty.'); }
  if (!raw || raw.format !== LIBRARY_FORMAT) return {library: emptyLibrary(), problems: raw ? [...problems, 'Unknown library format; starting empty.'] : problems};
  const user = [];
  for (const entry of Array.isArray(raw.user) ? raw.user.slice(0, LIBRARY_LIMITS.user) : []) {
    try {
      if (!String(entry?.presetId).startsWith('user.') || user.some(p => p.presetId === entry.presetId)) throw new Error('bad id');
      user.push(userPreset(entry));
    } catch (error) { problems.push('Dropped stored patch ' + JSON.stringify(entry?.name ?? '?') + ': ' + error.message); }
  }
  const ids = list => Array.isArray(list) ? list.filter(id => typeof id === 'string' && S.ID.test(id)) : [];
  let library = freeze({format: LIBRARY_FORMAT, user: freeze(user), favorites: freeze([...new Set(ids(raw.favorites))].slice(-LIBRARY_LIMITS.favorites)),
    recents: freeze([...new Set(ids(raw.recents))].slice(0, LIBRARY_LIMITS.recents)), draft: null});
  if (raw.draft) {
    try { library = setDraft(library, raw.draft); } catch (error) { problems.push('Dropped stored draft: ' + error.message); }
  }
  return {library, problems};
}
/** Write the library; returns null or an error message (quota, private mode). */
export function writeLibrary(storage, library) {
  try { storage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library)); return null; }
  catch (error) { return 'The instrument library could not be saved in this browser (' + (error?.name ?? 'error') + ').'; }
}

function words(text) { return String(text).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, ''); }

/**
 * Filter entries [{preset, family, factory}] by scope, family and query (every word must match the
 * name, family, tags or description). Recent keeps the library's most-recent-first order.
 */
export function searchPresets(entries, {query = '', family = '', scope = 'all', library = emptyLibrary()} = {}) {
  if (!SCOPES.includes(scope)) throw new RangeError('Unknown scope ' + scope + '.');
  const terms = words(query).split(/\s+/).filter(Boolean);
  let list = entries.filter(entry => {
    const id = entry.preset.presetId;
    if (scope === 'favorites' && !library.favorites.includes(id)) return false;
    if (scope === 'recent' && !library.recents.includes(id)) return false;
    if (scope === 'user' && entry.factory) return false;
    if (scope === 'factory' && !entry.factory) return false;
    if (family && entry.family !== family) return false;
    if (!terms.length) return true;
    const text = words([entry.preset.name, entry.family, entry.preset.category, ...entry.preset.tags, entry.preset.description].join(' '));
    return terms.every(term => text.includes(term));
  });
  if (scope === 'recent') list = list.sort((a, b) => library.recents.indexOf(a.preset.presetId) - library.recents.indexOf(b.preset.presetId));
  return list;
}

/** Library entries for the user's bank, in the same shape as factory entries. */
export function userEntries(library) {
  return library.user.map(preset => freeze({preset, family: 'User', factory: false}));
}

