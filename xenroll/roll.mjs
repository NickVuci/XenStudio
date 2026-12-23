// XenRoll: the notes and curves of a XenCore project over time and pitch, on any page.
import {projectDuration} from 'xencore/music';
import {HEIGHT, WIDTH, createCamera} from './camera.mjs';
import {createGrid} from './grid.mjs';
import {createNavigators} from './navigator.mjs';
import {createNotes} from './notes.mjs';
import {createOverlays} from './overlays.mjs';
import {anchoredView} from './precision.mjs';
import {fitEvents} from './viewport.mjs';
import {node} from './dom.mjs';

const EVENTS = ['view', 'notes', 'timeline', 'notice'];
const report = globalThis.reportError?.bind(globalThis) ?? (error => setTimeout(() => { throw error; }));
let count = 0;

export function createXenRoll(element, {session, settings = {}, extras = {}, labels = {}, navigators = {}, live}) {
  const clipId = 'xenroll-plot-' + ++count, clip = 'url(#' + clipId + ')';
  const cut = node('rect', {class: 'xenroll-plot', x: 82, y: 28, width: 902, height: 390});
  const layers = {
    grid: node('g', {class: 'xenroll-grid'}),
    under: node('g'),
    cell: node('g', {class: 'xenroll-cell', 'aria-hidden': 'true'}),
    notes: node('g', {class: 'xenroll-notes', 'clip-path': clip}),
    over: node('g'),
    playhead: node('g', {class: 'xenroll-playhead', 'pointer-events': 'none'}),
    top: node('g'),
  };
  const svg = node('svg', {viewBox: `0 0 ${WIDTH} ${HEIGHT}`, preserveAspectRatio: 'none', role: 'none'});
  const defs = node('defs'), plotClip = node('clipPath', {id: clipId});
  plotClip.append(cut); defs.append(plotClip); svg.append(defs, ...Object.values(layers));
  element.classList.add('xenroll');
  for (const [name, value] of [['role', 'application'], ['tabindex', '0'], ['aria-label', 'Piano roll']]) if (!element.hasAttribute(name)) element.setAttribute(name, value);
  element.replaceChildren(svg);

  const listeners = new Map(EVENTS.map(type => [type, new Set()]));
  function on(type, listener) {
    const list = listeners.get(type);
    if (!list) throw new RangeError('XenRoll has no "' + type + '" event. It has: ' + EVENTS.join(', ') + '.');
    list.add(listener);
    return () => { list.delete(listener); };
  }
  // A page listener that fails is reported like any other page error. It never stops the roll.
  function emit(type, detail = {}) {
    for (const listener of listeners.get(type)) try { listener(detail); } catch (error) { report(error); }
  }

  // When the last note stops. Kept until the notes change.
  let measured = null, notesEnd = 0;
  function length() {
    const {realized} = session.snapshot();
    if (realized !== measured) { measured = realized; notesEnd = projectDuration(realized); }
    return Math.max(notesEnd, extras.end?.() ?? 0);
  }

  let pending = 0, pendingNotes = 0;
  const camera = createCamera(svg, {end: length, clip: cut});
  const core = {
    element, svg, session, camera, layers, clip, labels, emit, length, playhead: 0,
    settings: () => ({timeGuides: true, timeSnap: true, newNotes: 'seconds', track: null, ...(typeof settings === 'function' ? settings() : settings)}),
    cancel: () => live.cancel(),
    setView, geometry,
  };
  // Until the gestures and the selection move here too, the page keeps them and the roll looks at them.
  Object.defineProperties(core, Object.getOwnPropertyDescriptors({
    get tool() { return live.tool; }, get gesture() { return live.gesture; }, get selection() { return live.selection; },
  }));
  core.grid = createGrid(core);
  core.notes = createNotes(core);
  const overlays = createOverlays(core), bars = createNavigators(core, navigators);

  function drawNotes() {
    if (pendingNotes) { cancelAnimationFrame(pendingNotes); pendingNotes = 0; }
    core.notes.draw();
    emit('notes');
  }
  /** Draw the notes again on the next frame. */
  function queueNotes() { pendingNotes ||= requestAnimationFrame(() => { pendingNotes = 0; drawNotes(); }); }

  function drawPlayhead() {
    const {view, plot, x} = camera, t = core.playhead;
    layers.playhead.replaceChildren();
    if (t >= view.start && t <= view.start + view.span) {
      const px = x(t);
      layers.playhead.append(node('line', {x1: px, x2: px, y1: plot.top, y2: plot.bottom, class: 'playhead'}),
        node('path', {d: 'M' + (px - 5) + ' 23H' + (px + 5) + 'L' + px + ' 29Z', class: 'playhead-mark'}));
    }
    bars.mark();
  }

  /** Draw everything now. */
  function render() {
    const started = performance.now();
    if (pending) { cancelAnimationFrame(pending); pending = 0; }
    const missing = core.grid.draw();
    layers.cell.replaceChildren();   // the pointer shows it again when it moves
    bars.draw();
    drawNotes();
    drawPlayhead();
    overlays.draw();
    emit('view', {...missing, ms: performance.now() - started});
  }
  // Whoever changes the project, the roll follows on the next frame, unless the page draws it sooner. Changes to
  // the sound and saved files don't show here.
  const unfollow = session.subscribe(({before, after}) => {
    if (before.settings === after.settings && ['project', 'rhythm', 'guides', 'tracks'].every(part => before.value[part] === after.value[part])) return;
    pending ||= requestAnimationFrame(() => { pending = 0; render(); });
  });
  const watch = new ResizeObserver(() => render());
  watch.observe(element);

  /**
   * Where things are now. `x` and `y` place seconds and pitches in the drawing, in the units of `plot`; `timeAt`
   * and `pitchAt` go back; `path` and `visible` are for a whole note. The other three are for things beside the
   * drawing, and null while the roll is not on screen: `pixel` is one CSS pixel in drawing units, `margins` are
   * the CSS pixels around the plot, and `client` is where its left and right edges are on the page.
   */
  function geometry() {
    const {view, plot, x, y, timeAt, pitchAt} = camera, r = camera.size(), shown = r.width > 0 && r.height > 0;
    const across = units => units / WIDTH * r.width, down = units => units / HEIGHT * r.height;
    return {
      view: {...view}, plot: {...plot}, x, y, timeAt, pitchAt, path: core.notes.path, visible: core.notes.visible, node,
      pixel: shown ? {x: WIDTH / r.width, y: HEIGHT / r.height} : null,
      margins: shown ? {left: across(plot.left), top: down(plot.top), right: across(WIDTH - plot.right), bottom: down(HEIGHT - plot.bottom)} : null,
      client: shown ? {left: r.left + across(plot.left), right: r.left + across(plot.right)} : null,
    };
  }

  /** `explicit` allows more time on screen than there is music. `keep` leaves a gesture that moves the view alone. */
  function setView(next, {explicit = false, keep = false} = {}) {
    if (!keep) { bars.stop(); core.cancel(); }
    const view = camera.limit(next, {explicit});
    if (!view) { emit('notice', {message: 'View: numerical limits exceeded.', error: true}); return; }
    camera.view = view;
    render();
  }
  /** Move by a fraction of what is on screen: {time: .2} is a fifth of it to the right. */
  function pan({time = 0, pitch = 0}) {
    const {view} = camera;
    setView({...view, start: view.start + view.span * time, low: view.low + view.range * pitch});
  }
  /** Show `time` or `pitch` times as much; less than 1 zooms in. `at` is what stays in place, from 0 to 1. */
  function zoom({time = 1, pitch = 1, at = .5}) {
    const {view} = camera, span = time === 1 ? view.span : Math.max(.25, Math.min(camera.longest(view.span), view.span * time));
    const range = pitch === 1 ? view.range : Math.max(120, Math.min(camera.widest, view.range * pitch));
    setView(anchoredView(view, {span, range, timeFraction: time === 1 ? .5 : at, pitchFraction: pitch === 1 ? .5 : at}));
  }
  /** Fit everything on the timeline. `axis` 'time' or 'pitch' leaves the other as it is. */
  function fit({axis} = {}) {
    const all = fitEvents([...session.snapshot().realized.events, ...(extras.events?.() ?? [])], {all: true}), {view} = camera;
    if (axis !== 'pitch') bars.shrink();
    setView(axis === 'time' ? {...view, start: all.start, span: all.span} : axis === 'pitch' ? {...view, low: all.low, range: all.range} : all);
  }
  function fitSelection() {
    core.cancel();
    const chosen = session.snapshot().realized.events.filter(e => core.selection.has(e.id));
    if (chosen.length) setView(fitEvents(chosen));
  }
  /** The view a new project starts with. */
  function resetView() { bars.shrink(); setView(fitEvents([], {all: true})); }

  /** `follow` keeps a playhead that leaves the screen in view, unless a gesture is using the view. */
  function setPlayhead(seconds, {follow = false} = {}) {
    core.playhead = seconds;
    const {view} = camera;
    if (follow && !bars.dragging() && !live.busy() && (seconds < view.start || seconds > view.start + view.span * .9)) {
      setView({...view, start: Math.max(0, seconds - view.span * .15)});
    } else drawPlayhead();
  }

  return Object.freeze({
    element, on, render, geometry,
    get view() { return {...camera.view}; },
    setView, pan, zoom, fit, fitSelection, resetView, setPlayhead,
    addOverlay: overlays.add,
    /** Draw the overview bars again: the page's end of the timeline has changed. */
    drawNavigators: bars.draw,
    stopNavigating: bars.stop,
    navigating: bars.dragging,
    destroy() {
      unfollow(); watch.disconnect();
      cancelAnimationFrame(pending); cancelAnimationFrame(pendingNotes);
      element.replaceChildren(); element.classList.remove('xenroll');
    },
    // For the page's own gestures and selection, until they move here.
    _: {camera, layers, queueNotes, drawNotes, grid: core.grid, notes: core.notes},
  });
}
