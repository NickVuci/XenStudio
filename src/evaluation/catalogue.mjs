import {intervalValueKey} from 'xencore';
import {encodePitchDocument} from 'xencore/project';

export const CATALOGUE_VERSION = 1;
const check = (id, expected, observe) => ({id, expected, observe});
const close = (a, b, tolerance = 1e-8) => Math.abs(a - b) <= tolerance;
const event = (state, id) => state.realized.events.find(item => item.id === id);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const value = (ok, actual) => ({ok, actual});
const compareCurve = (original, current) => current && original && same(original.pitchCurve, current.pitchCurve)
  && original.start === current.start && original.duration === current.duration && original.amplitude === current.amplitude;

export const catalogue = [
  {
    id: 'FREE-GLIDE', requirements: ['FREE', 'F01'], domain: 'Freeform', quick: true, fixture: 'pedal-v1',
    title: 'Draw a freeform answer',
    task: 'Draw a rising and falling glide over the sustained pedal. Undo the new glide, then redo it.',
    objective: 'Build a second voice that overlaps the pedal and keeps its continuous contour through history.',
    hints: ['Choose Curve and drag inside the canvas. Bend your path as you move right.', 'Use Undo, then Redo in the document toolbar.'],
    precondition: s => s.realized.events.length === 1 && !!event(s, 'pedal'),
    steps: [
      check('draw', 'A new overlapping contour with at least three distinct pitches', ({state, signal, baseline}) => {
        if (signal !== 'edit') return;
        const added = state.realized.events.filter(e => e.id !== 'pedal'), glide = added[0];
        const pitches = glide ? new Set(glide.pitchCurve.map(k => k.pitch.toFixed(3))).size : 0;
        const overlap = Boolean(glide && glide.start < 4 && glide.start + glide.duration > 0);
        return value(added.length === 1 && overlap && pitches >= 3 && compareCurve(event(baseline, 'pedal'), event(state, 'pedal')),
          {newEvents: added.length, distinctPitches: pitches, overlap, curve: glide?.pitchCurve.slice(0, 8) ?? []});
      }),
      check('undo', 'Undo leaves the original pedal unchanged', ({state, signal, baseline}) => signal === 'undo' &&
        value(state.realized.events.length === 1 && compareCurve(event(baseline, 'pedal'), event(state, 'pedal')), {events: state.realized.events.length})),
      check('redo', 'Redo restores the same previously drawn contour', ({state, signal, checkpoints}) => {
        if (signal !== 'redo') return;
        const glide = state.realized.events.find(e => e.id !== 'pedal');
        return value(same(glide, checkpoints[0].state.realized.events.find(e => e.id !== 'pedal')),
          {events: state.realized.events.length, knots: glide?.pitchCurve.length ?? 0});
      })
    ]
  },
  {
    id: 'TONAL-22', requirements: ['MATH', 'M02'], domain: 'XenTonal', quick: true, fixture: 'chord-22-v1',
    title: 'Build a 22edo reference for a chord',
    task: 'Create an equal division reference named edo22 with a new root named R at 240 Hz, 22 divisions and an octave period. Apply the preview.',
    objective: 'Connect the existing 0/7/13-step chord to a reference while preserving the original pitches.',
    hints: ['Open a tuning or the + above the notes, then More, then Tonal references, and use the reference builder.', 'Choose Equal divisions, enter period 2/1, and apply the preview after checking the settings.'],
    precondition: s => s.realized.events.length === 3 && s.doc.project.context === null,
    steps: [check('reference', 'Exact 22edo steps and a 240 Hz root; chord unchanged', ({state, signal, baseline}) => {
      if (signal !== 'edit') return;
      const context = state.doc.project.context;
      const ref = context?.collection.references.find(item => item.id === 'edo22');
      const root = context?.roots.find(item => item.id === 'R');
      const memberKeys = ref?.members.map(member => intervalValueKey(member.interval)) ?? [];
      const expected = ['2:1/22', '2:7/22', '2:13/22'];
      const unchanged = same(state.realized.events, baseline.realized.events);
      const hasSteps = expected.every(key => memberKeys.includes(key));
      return value(root?.hz === 240 && ref?.rootHz === 240 && ref.members.length === 22 && hasSteps && unchanged,
        {members: memberKeys.length, rootHz: root?.hz ?? null, hasSteps, unchanged});
    })]
  },
  {
    id: 'RHYTHM-TEMPO', requirements: ['RHYTHM', 'R02'], domain: 'XenRhythm', quick: true, fixture: 'mixed-time-v1',
    title: 'Separate musical beats from clock time',
    task: 'Set the constant tempo to 60 BPM. The beat voice should move later while the clock-time glide stays in place.',
    objective: 'Hear a change from simultaneous entrances to alternating ones.',
    hints: ['Open the Rhythm bar below the piano roll.', 'Enter 60 after ♩ = and press Enter or choose Set.'],
    precondition: s => close(event(s, 'beat')?.start, 1) && close(event(s, 'clock')?.start, 1),
    steps: [check('retime', 'Beat event starts at 2 s, lasts 2 s and its second knot is at +1 s; clock event unchanged',
      ({state, signal, baseline}) => {
        if (signal !== 'edit') return;
        const beat = event(state, 'beat');
        const untouched = compareCurve(event(baseline, 'clock'), event(state, 'clock'));
        const native = state.doc.project.events.find(e => e.id === 'beat');
        return value(close(beat?.start, 2) && close(beat?.duration, 2) && close(beat?.pitchCurve[1]?.offsetSeconds, 1)
          && native?.anchor === 'beats' && untouched,
        {beatStart: beat?.start ?? null, beatDuration: beat?.duration ?? null,
          knotOffset: beat?.pitchCurve[1]?.offsetSeconds ?? null, nativeAnchor: native?.anchor ?? null, clockUnchanged: Boolean(untouched)});
      })]
  },
  {
    id: 'AUDIO-PLAY', requirements: ['TRANSPORT', 'SYNTH', 'A01', 'A04'], domain: 'XenSound', quick: true, fixture: 'answer-v1',
    title: 'Assign an additive timbre and audition the phrase',
    task: 'Set Harmonic partials as the project instrument. Play the phrase and press Stop while it is playing.',
    objective: 'Hear how a sustained additive partial series shapes a pedal and a continuous glide.',
    hints: ['Open Instrument, select Harmonic partials and set it as the project default.', 'Press Play in the transport, wait for the playing state, then press Stop.'],
    manual: 'Describe the glide clarity and what you heard when you stopped playback.',
    precondition: s => s.realized.events.length === 2 && s.doc.sound === null,
    steps: [
      check('assign', 'Harmonic additive instance assigned without changing music', ({state, signal, baseline}) => {
        if (signal !== 'edit') return;
        const sound = state.doc.sound;
        const instance = sound?.instruments[sound.defaultInstrument];
        const preset = instance?.presetOrigin?.presetId ?? null;
        const unchanged = same(state.realized.events, baseline.realized.events);
        return value(preset === 'xs.additive-harmonic' && unchanged, {preset, musicUnchanged: unchanged});
      }),
      check('playing', 'Production transport enters playing with the assigned instrument', ({state, signal, checkpoints}) =>
        signal === 'playing' && value(state.transport.state === 'playing' && state.doc.sound === checkpoints[0].state.doc.sound,
          {transport: state.transport.state, instrumentRetained: state.doc.sound === checkpoints[0].state.doc.sound})),
      check('stop', 'Stop resets the transport position to zero', ({state, signal}) => signal === 'stopped' &&
        value(state.transport.state === 'idle' && state.transport.position === 0, {transport: state.transport.state, position: state.transport.position}))
    ]
  },
  {
    id: 'STUDIO-APPLY', requirements: ['SYNTH', 'STUDIO', 'A04'], domain: 'XenSound', quick: true, fixture: 'answer-v1',
    title: 'Choose a XenSound Studio patch, shape it and apply it',
    task: 'Open Instrument, find a Studio patch in Browse (for example Satin Sub), turn one of its macros in Play, then set it as the project default. Play and stop.',
    objective: 'Audition, tweak and apply a factory patch in one step while the music stays unchanged.',
    hints: ['Search or filter in Browse; press Play highlighted or Space to hear a patch before choosing it.', 'Macros are in Play. Set project default applies the edited patch as one undoable step.'],
    manual: 'Describe how the macro changed the sound and whether the preview matched playback.',
    precondition: s => s.realized.events.length === 2 && s.doc.sound === null,
    steps: [
      check('apply', 'A Studio (xs.hybrid) instance with an edited macro is the default; music unchanged', ({state, signal, baseline}) => {
        if (signal !== 'edit') return;
        const sound = state.doc.sound, instance = sound?.instruments[sound.defaultInstrument];
        const preset = instance?.presetOrigin?.presetId ?? null, unchanged = same(state.realized.events, baseline.realized.events);
        const macros = instance ? [1, 2, 3, 4].map(i => instance.values['macro' + i]) : [];
        return value(instance?.definition.id === 'xs.hybrid' && !!preset?.startsWith('xss.') && macros.some(x => x > 0) && unchanged,
          {definition: instance?.definition.id ?? null, preset, macros, musicUnchanged: unchanged});
      }),
      check('playing', 'Production transport plays the applied patch', ({state, signal, checkpoints}) =>
        signal === 'playing' && value(state.transport.state === 'playing' && state.doc.sound === checkpoints[0].state.doc.sound, {transport: state.transport.state})),
      check('stop', 'Stop returns to idle at zero', ({state, signal}) => signal === 'stopped' &&
        value(state.transport.state === 'idle' && state.transport.position === 0, {transport: state.transport.state, position: state.transport.position}))
    ]
  },
  {
    id: 'UX-FIT', requirements: ['VIEW', 'ACCESS', 'U01'], domain: 'Discoverability', quick: true, fixture: 'far-apart-v1',
    title: 'Find the rest of the phrase',
    task: 'Bring both events into view together.',
    objective: 'Find the simplest way to see a phrase that spans more time than the initial view.',
    hints: ['Look near the canvas for the view controls.', 'Use Fit all, or press F with the canvas focused.'],
    manual: 'Record where you looked first and what you expected the control to do.',
    view: {start: 0, span: 8, low: 1200 * Math.log2(110), range: 3600},
    precondition: s => s.view.span === 8 && !!event(s, 'answer'),
    steps: [check('fit', 'The viewport contains both events from start to end', ({state, signal}) => {
      if (signal !== 'view') return;
      const {start, span, low, range} = state.view;
      const pitches = state.realized.events.flatMap(e => e.pitchCurve.map(k => k.pitch));
      return value(start === 0 && start + span >= 15.5 && Math.min(...pitches) >= low && Math.max(...pitches) <= low + range,
        {start, end: start + span, containsPitches: Math.min(...pitches) >= low && Math.max(...pitches) <= low + range});
    })]
  }
];
export const findCase = id => catalogue.find(test => test.id === id);

function manualCase(id, requirements, domain, fixture, title, task, objective, observation, hints = []) {
  return {id, requirements, domain, fixture, title, task, objective, manual: observation, hints, steps: []};
}

catalogue.push(
  {
    ...manualCase('FREE-EDIT', ['FREE','F01','F02'], 'Freeform', 'answer-v1', 'Edit the glide while keeping its shape',
      'Select the upper glide and set its Gain to 0.2. Undo and redo the edit. Then try marquee and resize in the scratch project.',
      'Preserve a continuous line while changing how strongly it sounds.',
      'Describe any problems selecting, resizing, cancelling or recovering the intended line.',
      ['Choose Select and click the upper curve.', 'In the event inspector, set Gain and use Apply edit.']),
    steps: [
      check('gain', 'Gain changes to 0.2 and the glide keeps its time and pitch curve', ({state,baseline,signal}) => {
        if (signal !== 'edit') return;
        const prior = event(baseline,'reply'), current = event(state,'reply');
        const preserved = Boolean(current && compareCurve({...prior,amplitude:.2},current));
        return value(preserved && compareCurve(event(baseline,'pedal'),event(state,'pedal')),
          {gain:current?.amplitude ?? null, preserved});
      }),
      check('undoGain','Undo restores the initial gain without editing the music',({state,baseline,signal}) =>
        signal === 'undo' && value(same(state.realized.events,baseline.realized.events),{gain:event(state,'reply')?.amplitude ?? null})),
      check('redoGain','Redo reinstates the same edit',({state,signal,checkpoints}) =>
        signal === 'redo' && value(same(state.realized.events,checkpoints[0].state.realized.events),{gain:event(state,'reply')?.amplitude ?? null}))
    ]
  },
  manualCase('VIEW-NAV', ['VIEW','F02','U01'], 'Freeform', 'far-apart-v1', 'Navigate to a distant answer',
    'Pan to the second phrase, zoom the pitch axis independently, enter a numerical viewport range, then locate the playhead. Try Escape during a navigator drag.',
    'Move between phrases without changing their pitches or start times.',
    'Record focus, range legibility and any operation that unexpectedly edited the phrase.',
    ['Use the time overview below the canvas. The pitch overview adjusts a separate range.']),
  manualCase('MATH-REFS', ['MATH','M01','M03','M04','M05'], 'XenTonal', 'harmony-22-v1', 'Compare reference constructions',
    'Inspect the embedded 5L 2s MOS, weight 4:1. Create 12 equal octave divisions and 13 equal tritave divisions from 240 Hz. Create a ratio reference with 5/4 and 10/8 as separate members. Try a generated 3/2 chain and a scale from selected members.',
    'Verify 100¢ steps, 22 equal units in 5L 2s, a 720 Hz tritave and two 300 Hz aliases. The expected MOS step sequence is 4,4,4,1,4,4,1.',
    'Record observed values, any octave assumption and where exact identities were difficult to inspect.',
    ['Reference construction and coincidences are under Tonal references, in More on the tuning panel.']),
  manualCase('TONAL-IDENTITY', ['IDENTITY','T01','T02'], 'XenTonal', 'ji-texture-v1', 'Bind a voice to its own root',
    'Inspect the two independent 240 Hz roots. Bind the reply at an inner knot, first preserving sound and then aligning it. Switch which references display and which are snap targets. Detach the reply, undo and compare.',
    'Use stable root and alias identities while controlling when the sound changes.',
    'Record which voices moved, how the two bind modes differed, and whether the knot and alias were clear.',
    ['Select the reply and open Pitch identity. Inspect the active reference, member and native knot.']),
  manualCase('TONAL-TX', ['TX','T03','T04'], 'XenTonal', 'ji-texture-v1', 'Preview a dependent retune and undo it',
    'Retune the root of the degree-bound voice using Preserve and Follow previews. Cancel one preview; apply the other and undo. Try an exact interval and its inverse, an ED-step shift, a cents shift, explicit identity conversion, group quantize and shape-changing retune. Invalidate an open preview with another edit and try to apply it.',
    'Keep the two roots independent and ensure that shape or identity changes are deliberate.',
    'Record what changed after each preview, whether inverse transposition restored identity, and whether a stale preview could be applied.',
    ['Use the root preview under Tonal references, in More on the tuning panel and the Pitch transformations disclosure for the selection.']),
  manualCase('RHYTHM-GRIDS', ['RHYTHM','R01','A02'], 'XenRhythm', 'polymeter-v1', 'Compare accents across three grids',
    'Inspect the 2+2+3 grid and phase-shifted triplets against quarters. Enable distinct click streams, switch coincident clicks between merged and separate, then seek into the tempo ramp. Try a weighted subdivision and a group onset snap.',
    'Hear independent phase and accents while beat-bound and seconds-bound voices coexist.',
    'Report audible alignment, whether each grid was independently controllable, and whether stop silenced clicks.',
    ['Open the Rhythm bar below the piano roll. Click targets are independent from guide and snap targets.']),
  manualCase('AUDIO-TRANSPORT', ['TRANSPORT','A01','A02'], 'Transport', 'polymeter-v1', 'Seek, pause and stop across a tempo ramp',
    'Play and seek into a sustained voice. Pause, resume, scrub and stop. Try follow, audio delay compensation, click-only and returning from a backgrounded tab.',
    'Preserve the intended place in the score and avoid stuck voices or incorrect timing.',
    'Describe audible onset, interruption/resume, device output and silence after Stop.',
    ['Use the numerical position field to seek precisely, or drag the playhead on the ruler.']),
  manualCase('SOUND-ENGINES', ['SYNTH','A04'], 'XenSound', 'answer-v1', 'Orchestrate the pedal and the reply',
    'Try Reed, Harmonic partials, FM bell, PM keys and Reference sample. Set separate instruments on the pedal and the reply, then compare project default and event assignments. Undo and redo one instrument change. Export and reopen the sample assignment.',
    'Hear the same continuous-pitch material through subtractive, additive, FM, PM and sample engines.',
    'Record the engines heard, any missing or silent sample, glide differences and assignment workflow.',
    ['Select a voice before setting its instrument. Clear the selection before changing the project default.']),
  manualCase('SOUND-SPECTRUM', ['SPECTRUM'], 'XenSound', 'harmony-22-v1', 'Fit a spectrum to a tuning',
    'Assign an additive default. Edit the partials, try fixed and inharmonic ratios, then derive a spectrum from a tuning. Compare the theory spectrum, measured spectrum and dissonance plot against playback.',
    'Hear how changing partial placement affects the sustained 22edo chord.',
    'Record generated partials, plot interpretability, register dependence and the perceived effect on the chord.',
    ['Open Advanced sound, then Spectrum and partials.']),
  manualCase('SOUND-EXPRESSION', ['EXPRESSION'], 'XenSound', 'polymeter-v1', 'Shape a beat-bound voice across a tempo change',
    'Assign an instrument and give the upper glide an amplitude lane and a pitch or filter modulator. Compare event, absolute and rhythmic lane time bases after changing tempo and moving or resizing the event. Undo the changes.',
    'Keep an expressive gesture aligned with its intended time reference.',
    'Record the parameter, timing mode and audible or visible differences after editing.',
    ['Select one voice and expand Event expression.']),
  manualCase('SOUND-MIX', ['MIX','TRANSPORT'], 'XenSound', 'answer-v1', 'Balance a dry pedal and a delayed reply',
    'Assign distinct instruments, route the reply to a bus, add delay, adjust the levels and try a compressor. Stop while the tail is audible. Compare dry and processed playback and check the cost indication.',
    'Keep the bass clear while preserving repeat timing and a predictable stop.',
    'Record routing, effect settings, onset alignment, tail behaviour and any audible clipping.',
    ['Under Advanced sound, open Mixing and effects.']),
  {
    ...manualCase('FILE-ROUNDTRIP', ['FILE','P01','P02'], 'Persistence', 'ji-texture-v1', 'Round-trip a mixed-anchor project',
      'Save the supplied current-schema project, then load that downloaded file. Verify the degree and beat anchors. Try an invalid or obsolete file and verify the good project remains open.',
      'Preserve canonical musical identity across a real file export and import.',
      'Record the compatible and rejected files, any browser download limitations, and the error message.'),
    steps: [
      check('export','Save completes for the initial project',({state,baseline,signal}) =>
        signal === 'save' && value(same(state.realized.events,baseline.realized.events),{events:state.realized.events.length})),
      check('reopen','Loaded canonical data matches the embedded current-schema project',({state,baseline,signal}) =>
        signal === 'load' && value(encodePitchDocument(state.doc) === encodePitchDocument(baseline.doc),
          {events:state.realized.events.length, references:state.doc.project.context?.collection.references.length ?? 0}))
    ]
  },
  {
    ...manualCase('RECOVERY-PHYSICAL', ['RECOVERY','P03'], 'Persistence', 'answer-v1', 'Exercise recovery in a disposable storage slot',
      'Open the recovery sandbox. Draw and edit, then reload and restore the current or previous generation. Open a second tab with the same sandbox URL to examine conflicts. Try discarding a copy. If your device allows it, repeat with storage denied.',
      'Check that recovery warns before replacing or discarding local work.',
      'Record the browser, permissions, which generation was restored, and the observed conflict or failure message.'),
    recovery: true
  },
  manualCase('ACCESS-TOUCH', ['ACCESS','U01','U02'], 'Discoverability', 'answer-v1', 'Edit from the keyboard and an actual touchscreen',
    'Try tab navigation and keyboard shortcuts, then on a touch device draw, pinch/pan, select and export in portrait and landscape. Interrupt a gesture by switching apps. If using a screen reader, check names, focus order and status announcements.',
    'Keep essential controls discoverable and avoid accidental edits or sound after interruption.',
    'Record input device, browser, viewport/orientation, focus or touch failures and the task affected.'),
  manualCase('PERF-CAPACITY', ['CAPACITY','A03','U03'], 'Performance', 'capacity-v1', 'Measure a dense 200-event passage',
    'Pan and zoom 60 times, drag five events, preview and apply five retunes and play the dense section. For hardware sign-off also time three cold loads. Repeat on the same device and audio output.',
    'Check load, edit/retune and frame latency under a representative polyphonic workload.',
    'Report device, browser, missed frames, load times and median/p95/max. Compare against 2 s load, 50 ms p95 edit and 16.7 ms p95 viewport at 60 Hz. Include audible overload or budget refusals.'),
  manualCase('DEVICE-DELIVERY', ['DELIVERY','U04'], 'Performance', 'answer-v1', 'Run hosted and portable on real hardware',
    'Open this workstation over HTTPS and open the portable build offline. On available desktop Safari, iPhone Safari and Android Chrome, play, edit, export and reopen. Try speakers and headphones, then background and resume.',
    'Check that the same musical task works across device and delivery constraints.',
    'Record actual device, OS, browser/version, origin, audio output and any unsupported capability.'),
  manualCase('COMPOSE-22', ['MUSIC','MATH','C01'], 'Composition', 'harmony-22-v1', 'Compose a 22edo exchange',
    'Develop the chord and answer into a 30–60 second two-voice phrase. Use 7- and 13-step harmony, the 5L 2s reference, free portamento, a group edit and an exact transposition. Export, reopen and listen.',
    'Develop a recognisable response while keeping the reference and glides stable.',
    'Describe the musical result, one point of friction and any problem that altered the intended pitches.'),
  manualCase('COMPOSE-JI', ['MUSIC','IDENTITY','C02'], 'Composition', 'ji-texture-v1', 'Compose with two independent JI roots',
    'Build a texture with a 4:5:6:7 sonority, a degree-bound glide and seconds-bound drone. Adjust one root and compare Preserve and Follow. Undo, export and reopen.',
    'Write an audible retuning contrast while keeping the other root independent.',
    'Describe the texture, how the two retunes sounded and what made the task hard.'),
  manualCase('COMPOSE-RHYTHM', ['MUSIC','RHYTHM','C03'], 'Composition', 'polymeter-v1', 'Compose a polymetric study',
    'Develop a 30–60 second 2+2+3 / 3:4 study with beat-anchored material, an absolute contour and both tempo ramp types. Use a non-octave reference and two different timbres. Seek, edit and reopen the result.',
    'Keep one part in musical beats while the other follows clock time.',
    'Describe alignment, a change of tempo you could hear, and any compositional constraint.'),
  manualCase('COMPOSE-13', ['MUSIC','MATH','C04'], 'Composition', 'tritave-v1', 'Compose across the tritave',
    'Build a 13edt phrase with overlapping voices, tritave repetitions, a contour and an exact transposition. Add beat-based material, change tempo and export.',
    'Hear 3:1 as the period and leave exact pitch identity intact during rhythmic changes.',
    'Record the musical result and any behaviour that suggested an octave assumption.'),
  manualCase('STUDIO-EDIT', ['SYNTH','STUDIO','SPECTRUM'], 'XenSound', 'harmony-22-v1', 'Design a patch for the 22edo chord',
    'In Instrument › Edit, start from Init or a Studio patch. Try a wavetable position and the cycle editor, an additive spectrum with exact ratios (measure it against the target), and a PM algorithm. Add two modulation routes with the route picker and check the depth shown at each destination. Compare A and B, Save As, export the patch file and import it again.',
    'Shape a timbre that suits the 22edo chord and keep it in your own library.',
    'Record which sources and routes you used, whether the measured spectrum matched the target, any confusing control and whether the patch file round-tripped.',
    ['Edit opens on Sources; the flow buttons switch to Filter, Effects and Modulation.']),
  manualCase('STUDIO-SHARED', ['SYNTH','STUDIO','P01'], 'XenSound', 'answer-v1', 'Edit a shared instrument for part of the music',
    'Assign one Studio patch to both voices. Select only the reply, edit the patch and apply it. Try "Apply to selection as new instance", undo, then "Update shared instrument". Save, reopen and check both voices.',
    'Change one voice without surprising the other, and know when a shared instrument changes everywhere.',
    'Record what each choice changed, how the mixed assignment was shown and whether one Undo reverted each apply.',
    ['The choice appears above Apply after you edit a project instrument.']),
  manualCase('STUDIO-MOBILE', ['STUDIO','ACCESS','U01','U02'], 'Discoverability', 'answer-v1', 'Use the Instrument sheet on a phone',
    'On a phone in portrait, open Instrument, browse with touch, audition, turn a macro, edit one route and apply. Rotate to landscape. Repeat a few steps with a keyboard or screen reader if available.',
    'Keep audition and apply reachable while editing on a small screen.',
    'Record device, browser, any control below 44 px or hidden behind the bar, focus problems and audible clicks or overloads.'),
  {
    ...manualCase('LISTEN-STUDIO', ['SYNTH','STUDIO','MUSIC','A04'], 'Listening', 'answer-v1', 'Listen to the Studio factory bank',
      'At a fixed output volume, audition each family in Browse (single note, chord and phrase previews) and open the four composition projects (22edo MOS, JI comparison, 13edt glides, variable tempo). Note any patch that is much louder or quieter, clicks, aliasing, stuck tails or tempo-sync drift.',
      'Owner listening acceptance of loudness consistency, tuning fit and absence of artefacts.',
      'Record the device and output, family-by-family observations, the worst patches and anything that should block release.'),
    listening: true
  },
  {
    ...manualCase('LISTEN-TIMBRE', ['SPECTRUM','SYNTH','MUSIC','A04'], 'Listening', 'answer-v1', 'Compare two matched timbres',
      'Choose a musical excerpt, then audition A and B at a fixed output volume. Use a blind trial or show their labels before listening.',
      'Assess attack, release, clarity, register consistency and tuning fit across static notes, glides and chords.',
      'Record both sets of ratings, your preference and a short listening observation.'),
    listening: true
  }
);
