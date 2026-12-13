// The application collector accepts classifications and units only. It never
// captures text fields, filenames, paths, URLs, exception stacks or project IDs.
export const BUILD = typeof __XENCORE_BUILD__ === 'string' ? __XENCORE_BUILD__ :
  (globalThis.document?.querySelector('meta[name=xencore-build]')?.content ?? 'source-unidentified');
const KEEP = 25;
const stateSignals = new Set(['edit', 'load', 'save', 'undo', 'redo', 'settings', 'view', 'starting', 'playing',
  'finished', 'paused', 'stopped', 'seek', 'interrupted', 'cancelled', 'empty', 'rejected', 'ineffective']);
const commands = /^(draw|move|resize|inspector|delete|tempo|rhythm|convert-time|move-rhythm|reference|identity|transform|sound-edit)$/;
const controls = /^(?:(?:tonal|identity|transform|sound|rhythm|event|view|time|pitch)-[a-z-]+|canvas|navigator|keyboard|tool|play|stop|pause|seek|save|load|undo|redo|fit|fit-selection|reset-camera|focus-canvas|select-all|delete|cycle-selection|audition)$/;
const safeCategory = raw => {
  const prefix = String(raw).match(/^[a-z -]+(?=:)/i)?.[0];
  if (prefix && /^(Audio|Event|Load|View|Sound|Playback|Recovery|Set tempo map|Set constant tempo|Export failed)$/i.test(prefix)) return prefix;
  return 'Workstation validation';
};
function errorSummary(raw) {
  const message = String(raw);
  // Match stable diagnostic categories and emit curated text only.
  const known = [
    [/stale|changed while/i, 'The operation used stale state.'],
    [/budget|limit|exceed|too (?:many|large)/i, 'A resource or numerical limit was exceeded.'],
    [/finite|invalid|expected|required|must be/i, 'An input did not satisfy validation.'],
    [/interrupt|cancel/i, 'Playback or editing was interrupted or cancelled.'],
    [/unavailable|not supported|storage/i, 'A required capability was unavailable.'],
    [/decode|malformed|format/i, 'The data could not be decoded in a supported format.']
  ];
  return {category: safeCategory(message), message: known.find(([pattern]) => pattern.test(message))?.[1] ?? 'The workstation reported an error.'};
}
export function createDiagnostics() {
  const actions = [], errors = [];
  const started = performance.now();
  const add = (list, fields) => {
    list.push({ms: Math.round(performance.now() - started), ...fields});
    if (list.length > KEEP) list.shift();
  };
  return {
    control(id) { if (controls.test(id)) add(actions, {kind: 'control', name: id}); },
    command(id) { if (commands.test(id)) add(actions, {kind:'command', name:id}); },
    signal(id) { if (stateSignals.has(id)) add(actions, {kind: 'state', name: id}); },
    error(raw) { add(errors, errorSummary(raw)); },
    snapshot(state, testing) {
      const nav = navigator;
      const os = nav.userAgent.match(/Android|iPhone|iPad|Windows|Macintosh|Linux/)?.[0] ?? 'Other';
      const browser = nav.userAgent.match(/(?:Edg|Firefox|FxiOS|CriOS|Chrome|Version)\/[0-9.]+/)?.[0] ?? 'Other';
      return {
        build: BUILD, testing, browser, os, origin: location.protocol === 'file:' ? 'portable' : 'served',
        viewport: {width: innerWidth, height: innerHeight}, coarsePointer: matchMedia('(pointer: coarse)').matches,
        state, actions: actions.slice(), errors: errors.slice()
      };
    }
  };
}
