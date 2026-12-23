# XenStudio — B.04 release candidate

## Current integrated capabilities and usage

This is the accepted B.01–B.03 executable under B.04 release verification, not an official release. The existing v0.1.1 artifact label is retained for compatibility; no release version has been authorized.

- **Start:** from the repository root, run `npm ci`, then `python apps/workstation/serve.py` (Windows: `py` if necessary). Open the printed URL. Alternatively run `npm run release:workstation`, or extract the successful CI artifact, and open the standalone `index.html`. Portable execution does not need network access; some OS file previewers do not execute local HTML.
- **Audio sync:** If the line reaches notes early, pause and open **More → Audio sync**. Apply the extra delay in milliseconds. Reset restores automatic compensation. This browser remembers the setting across sessions when local storage is available. Project files and scheduled audio stay unchanged. A top-level link with `?xen-sync-ms=110` applies 110 ms of additional playhead compensation once on opening. Use the value calibrated for your output and reset it when changing devices.
- **Tracks** — Tap a number to switch tracks, a title to open settings, or **+** to add a track. Mute and volume work independently.
- **Loop** — Press **L** or tap the repeat arrows beside Stop. Playback continues from the playhead, then repeats from zero through the end of the project, including recordings. Recording turns looping off. Loop mode is temporary and WAV export renders one pass.
- **Copy and paste** — Select notes or curves for **Copy**, **Duplicate**, **Delete** and **Deselect**. **Paste** appears after copying. Place the playhead on the ruler and paste onto the active track. Paste advances the playhead to the end of the new notes. Duplicate repeats the selection immediately after itself on the original tracks. Use Ctrl or Cmd with C, V or D. Each paste or duplication is one undo step. Opening another project clears the clipboard.
- **Draw** — Hold Draw, slide up to Note, Curve or Select, then release. You can also tap Draw and tap a choice. Keyboard shortcuts are N, C and V.
- **Erase** — Tap the eraser or press E. Tap a note or curve, or sweep across several on the active track. Release to delete them in one undoable edit. Escape or a second finger cancels the stroke. Tap Erase again to return to your last drawing tool. Right-drag on the roll to erase without switching tools.
- **Compose:** use Note, Curve, Select and Pan; draw arbitrary continuous pitch or explicit snapped events, select/edit groups, use the inspector, undo/redo, and play/pause/stop. Pan and pinch navigate; gesture cancellation must not edit the document.
- **Tuning panel:** the collapsed tab at the left edge of the piano roll (beside the note labels) opens the tuning panel; **T** toggles it. Set the root (note name + octave, or Hz, with ÷2/×2), the period (octave, tritave, fifth or any exact ratio such as `5/2` or `2^(19/12)`), the tuning (Off, Equal divisions with common-EDO chips, Just intonation presets or ratios, or a Temperament generator chain such as `5^(1/4)` meantone) and the scale (moment-of-symmetry patterns with modes, common 12-note scales, or click degrees to add/remove them). Each change applies at once as one undoable step; a chosen scale is carried to a new tuning. Notes explicitly bound to a degree are never moved silently: the panel asks whether they move with the tuning or keep their pitch. With a tuning shown, the gutter labels guides by step (or ratio for just intonation) instead of Hz. The panel owns the references named `tuning` and `scale`; everything else stays under Advanced tonal references.
- **Rhythm bar (B.07.2):** the bar below the piano roll sets tempo (♩ = BPM per canonical beat; integers, decimals or exact fractions), metre (Free, 2/4, 3/4, 4/4, 5/4 3+2, 6/8, 7/8 2+2+3) and subdivision (÷2, ÷3, ÷4, swing 2:1) and toggles Guides, Snap time and Metronome independently; **R** expands it into References, Tempo, Editing and Metronome sections (resizable; Escape collapses). Quick choices edit only the grid `main`, as one undoable edit (the first metre also sets the tempo); other grids are never changed, a custom `main` or a variable tempo map is only replaced after confirmation, and Free turns guides, snapping and clicks off without deleting references. Opening, closing or resizing the bar never changes the project; toggles and playback options are session-only.
- **Lanes (B.07.7, was References):** expand the Rhythm bar to see one lane per grid: its colour, name, a time-signature chip (any top number up to 32 over 1, 2, 4, 8 or 16, with grouping chips such as 2+2+3, or *N pulses in a span*), a subdivision chip (none, ÷2–÷6, swing 2:1 or custom weights) and **Show**, **Snap** and **Click** toggles, plus a strip of its boundaries lined up with the piano roll. Click a beat in the strip to accent it (again to silence it, again for normal); drag the strip to offset the lane in its own steps. The chevron opens per-level Show/Snap/Click (Bar, Beat, Group, Subdivision); the swatch opens the lane's name, colour, opacity and line style. **+ Time signature**, **+ Pulses** (a number against a lane's bar, or a ratio such as 3:2 over a span) and **Duplicate selected** add lanes; ⧉ and ✕ duplicate and remove (removal asks first). Show/Snap/Click and the style are saved with the project and each change is one undo step. **Exact settings** keeps the exact grid form (selecting a lane loads its fields), levels by weights or parts, accents as a list, shift and rotation. The alignment line states, exactly, how often all lanes repeat together and when their bars coincide. Guides are styled by role and later lanes use a different dash; at dense zooms the finest levels are hidden first and named, without changing snapping or clicks. Changing a lane never moves notes.
- **Tempo (B.07.4):** the Tempo section shows whether the tempo is constant or a variable map, and the tempo under the playhead (exact where held, ≈ inside a ramp). Edit points in the table (beat, ♩, curve to next; decimals and fractions are stored exactly); the draft previews how many beat-anchored notes would move, and **Apply points** commits it as one undoable edit. Exact text editing is unchanged, and Start seconds is shared by both. The optional **Tempo lane** draws BPM over time aligned with the piano roll: drag a point (rounded to 1/48 beat and 0.01 BPM, or to the active Snap time target; Escape cancels), Alt+click to add one, Delete to remove the focused one. Seconds-anchored notes never move when the tempo changes.
- **Editing (B.07.5):** the Editing section says whether the selection is anchored to seconds, beats or both, and each action (Anchor to beats, Anchor to seconds, Quantize group onset) states either why it is disabled (already anchored, no tempo, pitch-bound notes, mixed anchors, no snap level) or what it will do. The inspector shows a beat note's stored position read-only ("Stored: beat 3 + 1/2, length 1 beat"); editing stays in seconds. When New events is Beats, the Rhythm bar shows a New notes: beats chip.
- **Snapping (B.07.6):** time snap and pitch snap are independent; the Editing section names what each currently snaps to. With Snap time on, drawing fills grid cells: a click fills the cell under the pointer (highlighted while hovering), and a drag fills every cell it covers. Moving and resizing snap to the nearest guide. Quantize group onset follows the Snap time switch.
- **Guides:** the piano roll starts blank; **Properties ▸ Guides** turns on the seconds/Hz grid lines and lists every tuning with show/hide, colour, opacity and line style (saved with the project, one undo step each); rhythm lanes are styled from their swatch in the Rhythm bar. Several grids and tunings are drawn together in distinct colours; **Add tuning** adds another equal or just tuning on the same root. Hiding a guide never changes snapping or clicks.
- **Pitch:** add equal divisions (including non-octave periods), JI, finite, generator, scale and MOS references. Loaded temperament recipes are preserved. A new project has no tonal references and therefore no pitch guides; add references to get guides and snap targets. Show and target controls are independent; pitch snapping is Off or Tonal. Drawing and snapping default to absolute pitch. Explicitly bind a selected event and anchor knot to a symbolic interval or qualified degree, with Preserve sound or Align knot. Root and dependency edits require explicit preview/apply and preserve/follow choices. Exact transposition, cents movement, quantization, degree-to-interval conversion and detach/shape-changing retune follow the contextual inspector.
- **Time:** concurrent rhythmic reference grids, unequal groupings, phase alignment and variable tempo maps are supported. Seconds and beat anchoring are distinct; tempo changes transform beat-anchored contours while leaving absolute seconds events unchanged. Click streams and transport use the accepted scheduling engine.
- **MIDI export (B.08.1):** the **MIDI** menu beside Save/Load writes a Standard MIDI File for a DAW: **MPE** (one track per instrument, each note on its own channel with pitch bend, default ±48), **Split tracks** (one ordinary track per voice with its own pitch bend, default ±2, for any VST with one instance per track) or **Notes + tuning files** (a .zip of plain notes with .scl, .kbm and .tun for the tuning panel's tuning). Tempo maps become tempo changes, the 4/4, 7/8 and other metre presets become time signatures, and instruments become tracks. The menu reports what MIDI could not carry exactly. Set the synth's pitch-bend range to the exported range. The project is not changed. See [B.08.1](https://github.com/NickVuci/XenCore/blob/master/docs/B08_1_MIDI_EXPORT.md).
- **Save and recovery:** there is one project file format, `xen-workstation-project-v1` (music `xen-music-contour-v1`, optional pitch context, rhythm collection and tempo map). It keeps exact identities and temporal structure. Files in any other format are rejected; there are no import converters or lossy export copies before the first versioned release. IndexedDB stores working-copy recovery with conflicts and previous generations; it is not durable backup. Export JSON and reopen to verify. Undo history is not persisted. Storage permissions and file download support depend on browser/origin.
- **Limits:** the editor's historical audible range and resource budgets remain enforced; near-limit and physical-device usability are not guaranteed. No per-knot anchoring or XenSound branch features are included. Desktop automated WebKit is not physical Safari. The listening lab does not replace full editing or physical listening tests.
- **Verify** using the [development and CI policy](https://github.com/NickVuci/XenCore/blob/master/docs/DEVELOPMENT_AND_CI_POLICY.md). Comprehensive browser checks require the pinned Playwright installation and `PLAYWRIGHT_MODULE`. See [B.03 integrated acceptance](https://github.com/NickVuci/XenCore/blob/master/docs/B03_6G_INTEGRATED_ACCEPTANCE.md), [B.04 audit](https://github.com/NickVuci/XenCore/blob/master/docs/B04_1_RELEASE_CANDIDATE_AUDIT.md) and [manual checklist](https://github.com/NickVuci/XenCore/blob/master/docs/B04_2_MANUAL_ACCEPTANCE.md).

## Historical milestone notes

The following sections describe the original B.01 releases and their chronological changes. Statements about missing features, formats, browser coverage and version labels apply to those historical milestones, not the current integrated candidate.

The pre-release consolidation removed several things these notes describe: the root/period pitch reference and its guides, pitch lock and Retune selected button, the Legacy snap source, the v1–v5 file formats and their import, upgrade and Export-copy paths, localStorage recovery, single-grid rhythm documents (rhythm is always a collection of grids) and the old Xen Audio note API. See the decision in [DECISIONS.md](https://github.com/NickVuci/XenCore/blob/master/docs/xensound/DECISIONS.md).

Minimal browser editor using the existing Xen Math, Xen Music and Xen Audio
packages. No build step or new runtime dependencies.

## Run the portable release

Download the `xen-workstation-v0.1.1` artifact from a successful workstation CI run, extract it, and open `index.html` directly. The generated release embeds the shared engine code and CSS, and requires no server or internet connection. For a local build, run `npm ci` and `node apps/workstation/scripts/build-release.mjs` at repository root; open `dist/workstation/index.html`.

## Run from source

From the repository root:

```sh
python apps/workstation/serve.py
```

Open the printed URL (normally http://127.0.0.1:8000/apps/workstation/).
The launcher serves the repository root regardless of the working directory,
sets JavaScript MIME types explicitly, and disables caching during development.
If port 8000 is occupied use `python apps/workstation/serve.py --port 8001`.
On Windows, use `py` instead of `python` if necessary.

### Troubleshooting startup

The status must change from Loading workstation to Ready. If the whole interface
is inert, check the startup error shown below the canvas and the browser
developer console (F12, Console). Do not open index.html directly as a file,
or serve only apps/workstation. The shared engines live under public/ and
packages/. After updating branches, reload the page and stop any previous
server using the same port. A generic server is also acceptable if it serves the
whole repository and uses JavaScript MIME types for .js and .mjs files.

## Controls

- **Note:** drag horizontally at an arbitrary pitch, in either time direction.
  A tap creates a 25 ms note. Note pitch is taken at initial contact.
- **Curve:** draw left to right, moving freely vertically. One continuous voice
  follows the pitch points. Backward-time pointer samples are ignored because
  one voice cannot have multiple simultaneous pitches; overlap separate events
  for polyphony. Points are not quantized; the model limits points per event.
- **Select:** tap/click an event, drag to move it in time and pitch. Drag its
  right-end handle to stretch/compress the complete contour. Delete via button
  or Delete/Backspace when focus is on the canvas. Escape cancels a gesture.
- **Audition:** hear the pitch while drawing and moving; can be turned off.
  Pointer cancellation, lost capture and window blur release audition.
- **Play / Pause / Stop:** play from current position, pause at current position,
  or reset to zero. Seek with the time ruler or position slider. Seeking during
  playback cancels and reschedules remaining audio. Editing pauses playback.
- **Navigation:** time and pitch arrows pan; +/- zoom independently. Fit view
  shows the composition. Wheel scrolls pitch, Shift-wheel scrolls time,
  Ctrl/Meta-wheel zooms time. Touch uses the same pointer handlers and toolbar.
- **Pitch reference:** enter root in Hz (15–16000), period as ratio (e.g. 3/2,
  3, 1.5) or positive cents, then Apply. Changing the unit redisplays the
  committed period. Guide visibility and pitch locking are independent.
  The root is a solid line; other repetitions are dashed. Very dense grids
  (more than 128 potential guides in the viewport) show the root alone if
  visible, with a warning; locking still uses every repetition.
- **Lock pitch:** newly drawn notes and curve points snap to the nearest
  audible root repetition in logarithmic pitch. Curve segments interpolate
  continuously between snapped points, not in discrete steps. Vertical drags
  of selected events snap the first pitch point and transpose the entire
  contour, preserving interval shape; horizontal drags, selection clicks,
  and resizing do not retune. If no guide fits the whole contour, the edit
  is rejected. Turning locking on/off or applying a different reference
  never changes existing event pitches.
- **Retune selected:** explicitly snap every stored pitch point of the selected
  event to the current reference; timing, amplitude and other events are
  unchanged. This may change a curve's shape. Works whether locking is on or off.
- **Save / Load:** the xen-workstation-v1 JSON envelope stores the original
  xen-music-v1 project under music and rootHz, periodCents, showGuides and
  snapEnabled under reference. Old music-only files load with default reference
  settings (220 Hz, 1200 cents, guides on, lock off). Invalid imports leave the
  current project and reference intact. View and period display unit are not
  saved. This is explicit file persistence, not automatic browser storage.

## Architecture

SVG pitch-time viewport, absolute logarithmic cents (Hz labels), continuous
seconds. The existing math library handles pitch conversions, Xen Music handles
event edits and serialization, and its adapter supplies Xen Audio's scheduled
voices. Xen Transport owns playback state, audible position, cancellation and bounded
lookahead scheduling. The app owns view, gestures and selection. No looping.
Root/period references use Xen Math period functions and remain separate from
musical event data. No MIDI, scale templates or rhythmic quantization.

The view follows the donor's audible range 15–16000 Hz; imported projects outside
that range are rejected explicitly for this editor (the mathematical data model
itself can store them). The audio engine also checks device Nyquist limits.
Minimum UI event duration is 25 ms, not a rhythmic grid. Full data validation is performed on edits; viewport rendering is batched and playback duration is cached. The workstation rejects imports above 32 MiB or projects above 250,000 pitch points. Very large projects may require further performance work.
Single-pointer drawing is supported; multitouch gestures are not implemented.

## Tests

When selected by XenCore CI, the Workstation browser job uses Playwright for
interaction and integration tests across Chromium, Firefox and WebKit. It launches the actual Python development server, tests correct module MIME types and visible startup errors, then exercises the editor. Tests
cover mouse and touch drawing, audition, editing, viewport navigation, file
round trips, malformed imports, scheduled playback and seek/cancel behavior.
Audio calls are instrumented in the browser tests while using actual Web Audio.
Rendered PCM accuracy is independently covered by the existing Xen Music and
Xen Audio tests. Physical iOS/Android devices and real hardware latency are
not verified by desktop Chromium touch emulation.

Run locally from repository root with Playwright installed separately:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node apps/workstation/tests/browser.mjs
```

No public deployment or migration of other applications is included.
Root/period settings and locking are included in B.01.6; scale templates and
other theoretical features remain outside this milestone.

The reference and file-format unit tests run with
`node --test apps/workstation/tests/reference.test.mjs`. The browser suite also
checks ratio/cents input, visible guides, locked/unlocked drawing, non-destructive
settings changes, locked movement, explicit retuning, dense guides and legacy/
new project round trips.

## B.01.8a transport

Playback uses a 250 ms rolling horizon, a 25 ms pump and a 50 ms initial lead.
The engine schedules against the processing clock; the cursor follows the audible
clock. The scheduler pauses on missed notes, voice-capacity errors or context
interruptions. Resume explicitly using Play. Backgrounding the page pauses it.
Normal note attack/release and project file format are unchanged. Run transport
tests with `npm --prefix packages/xen-transport test`.

## B.01.8b editing and recovery

Undo/Redo buttons and Ctrl/Command+Z, Ctrl/Command+Shift+Z or Ctrl+Y operate on committed drawing, movement, resize, deletion, retune and reference changes. Each gesture is one transaction; cancelled/no-op gestures are not edits. History retains 64 prior states; unchanged events are shared and immutable. Loading/restoring resets history. A dirty indicator tracks the last export request or loaded document, and unsaved replacement requires confirmation after validating the new file. Browsers may display a generic close/reload warning only after user interaction.

A single local working copy per browser origin is written 400 ms after the latest transaction, on export/load, and best-effort on page hide. On restart, explicitly Restore working copy or Discard recovery; until then the old slot is protected. Recovery stores music, reference and dirty state, not undo history. Recovery is not a backup: private browsing, file:// storage policies, quota, abrupt crashes and other tabs may prevent saving. The status reports storage failure or conflict. Export JSON files for durable backups; a browser download request does not confirm the file was written. The file schemas are unchanged. No new musical features.

## B.01.8c canvas usability and precision

Select an event to show its inspector: enter start, duration, first frequency (Hz) and gain; Apply edit commits one undoable transaction. Numeric pitch deliberately bypasses pitch lock; a curve is transposed as a whole and duration scales the entire contour. Both resize grips stretch the curve; the left grip preserves the end and the right grip preserves the start. The readout shows time, frequency, relative cents and active gesture duration. Select chooses the nearest visible segment in screen pixels; Next overlap cycles nearby candidates. Pan tool supports drag and two-finger pinch/pan without editing. Ctrl/Command-wheel zooms time about the pointer; add Shift for pitch zoom. Follow is opt-in and scrolls by pages when the audible cursor nears the edge. Volume is an independent post-protection output gain (default 100%, not serialized). N/C/V/H select Note/Curve/Select/Pan, F fits, Space toggles playback, arrows pan, and existing undo/redo shortcuts remain. Form fields retain native keyboard behavior. SVG nodes and path geometry are retained for unchanged visible events, with time and pitch culling; viewport changes still update visible paths. No file format change. Physical-device ergonomics and portable Firefox/WebKit compatibility remain to be verified.

## B.01.8d stable baseline

Shared ESM packages: `packages/xen-math/index.mjs`, `packages/xen-music/index.mjs`, `packages/xen-audio/index.mjs` and `packages/xen-transport/index.mjs`. The Math entry point reexports the generated bundle; original root exports and existing bundle URLs remain compatible. Runtime code needs no npm dependencies. Install pinned development dependencies with `npm ci`. For full verification install Playwright 1.51.1 separately and its Chromium, Firefox and WebKit browsers, then run `PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs npm run verify`. Unit-only: `npm run verify -- --unit`. Browser-only after unit/build verification: `npm run verify -- --browser`. CI uses the same entry point and publishes the portable artifact only if every check passes. A file:// test blocks all HTTP(S) requests and asserts none were attempted, without asking browser offline emulation to block local navigation. Actual physical-device compatibility and recovery permissions vary. No schema or musical feature changes.

## B.01.9a selection and editing workflow

Select mode: click an event to select it; drag from empty canvas space to select every note/curve whose actual path intersects the rectangle (including held tails). On touch, tap a note to toggle it, drag a box to add notes, or tap empty space to clear. With a mouse, hold Shift to toggle notes or extend a selection. Select all / Ctrl/Command+A selects the entire project, including offscreen events. Drag a selected event to move the entire group; a stationary mouse click reduces selection to one. The common time/pitch shift is clamped to keep the group within time zero and the audible range. Pitch lock snaps the dragged anchor only, preserving all relative pitches; horizontal locked moves remain unquantized. Group dragging is silent; single-event audition is unchanged. Resize handles, numerical inspector and explicit retune remain single-event operations. Delete removes the group in one undoable transaction. Selection is transient UI state, not saved or added to history; undo restores music but does not restore a deleted selection. Cancelled selection gestures restore the prior selection. Escape first cancels a gesture, otherwise clears selection. Space plays/pauses and Home stops and resets the transport, including when a toolbar button has focus; editable inputs retain native keyboard behavior. Undo/redo tooltips and accessible names expose the next transaction; the editing action beside them is independent of transport messages. Project formats are unchanged. Physical mobile testing remains outstanding. This phase preserves the v0.1.0 branch and does not change the final layout yet.

## B.01.9b document layout and canvas navigation

The document-management area groups Undo/Redo (with action feedback), Save/Load, dirty state and recovery actions. Playback status is separate from document/operation notices and warnings. Desktop toolbars share rows where space permits; touch-sized axis controls remain next to the plot on narrow screens. Time controls sit above the ruler and pitch controls beside the vertical axis. The full timeline overview remains a keyboard-accessible range input below the plot. Wheel over the time ruler pans time; wheel over the Hz axis pans pitch. Ctrl/Command-wheel zooms that axis around the pointer; plot wheel shortcuts are unchanged.

Click or drag the timeline ruler in any tool to preview a seek position. During a playing scrub, playback pauses once, then resumes at the committed location if before the end. Escape/pointer cancellation restores the previous position and leaves transport paused. Fit all preserves the original origin and minimum view; Fit selection shows the full selected events with margins, including offscreen selected events and held curve tails. Exact view range opens numerical start/end (seconds) and low/high (Hz) fields. Apply validates increasing finite bounds, a minimum .25 s span, minimum 120-cent pitch span and the supported 15–16000 Hz range. An explicitly entered wider time span is allowed. Reset fields restores the current viewport. Unapplied drafts survive ordinary navigation; replacing a project resets them. Navigation and seeking do not change the composition, dirty state or edit history. Physical mobile ergonomics remain unverified; the final v0.1.1 release remains B.01.9c.

## B.01.9c/d — axis navigators and contextual organization

The primary strip groups document commands and transport without coupling their heights to recovery messages. Recovery opens on demand; its indicator signals pending or warning states. The edit action remains in the status bar. The time and pitch bounds are directly editable next to the axes; Apply range or Enter validates both, and Reset fields discards drafts without changing the view. Only modified fields are parsed, preserving exact untouched values. The overview window is independent of the playhead: drag its body to pan, either edge to zoom, or click outside to center. Pitch uses absolute logarithmic cents; time domain expands with the document, viewport and seek position. During a drag, its domain is frozen. Escape/cancel restores the original viewport. Each body/edge control supports Arrow and Page keys. The separate numerical transport position commits on change/Enter; Locate centers the time view on the playhead. Fit Time/Pitch preserve the other dimension; Reset view returns to the original default view. Existing axis buttons and ruler scrubbing remain available. The properties panel is persistent and collapsible, positioned beside the editor on wider displays and below on narrower displays. It houses reference settings, single-event editing and Retune, or a read-only selection extent. Tool modes, actions and options are grouped; Add is contextual. Plot gutter and label density respond to CSS pixel dimensions. No project schema, audio or history changes. Physical mobile testing and final release remain B.01.9e.

## B.01.9e usability refinements (development)

The time navigator now uses an explicitly labelled extent, with no invisible proportional padding. Fit All/Fit Time reset that extent to the fitted range (or the current playhead/document if farther); ordinary zoom/pan retains the full extent and extends it only when the view or playhead genuinely extends beyond it. A drag freezes the extent. To extend a full-width window, use the axis zoom/pan buttons or numerical bounds. The pitch navigator remains fixed to the supported 15–16000 Hz logarithmic domain. A seek beyond the current time extent redraws the window and playhead against the same scale. Play, Pause and Stop are independent, accessible SVG-glyph buttons. Play starts/resumes only; Pause retains position; Stop resets to time zero. Space toggles play/pause and Home stops/resets outside editable fields. The redundant return-to-start button is removed. Desktop mouse selection uses Shift; coarse-primary-pointer touch devices retain an Add selection control, reset when leaving Select. Range apply/reset fields are grouped, with reset view separate. No change to musical model, audio engine, history, or save format. Physical mobile and final release acceptance are still outstanding.

B.01.9e follow-up: fine-pointer desktop layouts omit redundant directional axis buttons; touch layouts retain them. Zoom buttons remain because the time extent can grow. Focus canvas (Shift+F) temporarily hides the properties panel and expands the plot; exit restores the previous panel state. The shortcut reference is accessible on demand. Enter applies numeric edits; Escape restores the committed reference, event, viewport or seek value without applying it. Selection is retained when switching tools and restored on cancelled drawing. Selecting without moving/resizing no longer pauses ongoing playback; edits still pause it. Idle transport stays stopped rather than becoming paused on ordinary edits. Routine edit notifications remain accessible but are visually consolidated into the latest edit label; document notices and errors remain visible. No schema or engine changes.\n
### Pointer and control tooltips

Hover the pitch-time grid to see the live pointer time (seconds) and frequency (Hz), both to four decimal places. The readout follows the pointer, flips at screen edges and does not intercept clicks or drawing. If pitch lock or the current gesture produces a different pitch from the raw pointer location, a separate Draw/Event pitch line identifies it. Touch gestures can show the readout while drawing; release dismisses it. Hover controls for descriptions and their applicable shortcuts after a short delay, or focus them using the keyboard. Undo/Redo help includes the next actual action. Recovery help includes its current status. Tooltips do not modify project data or editing history; no new dependencies are required.

### Compact axis layout

The high and low frequency inputs replace the duplicate endpoint tick labels, aligned to the plot boundaries in the frequency gutter. The vertical navigator spans the plot height. Time start/end inputs flank the horizontal viewport navigator and zoom controls in one compact axis strip, with only interior ruler labels below. The full timeline extent is labelled separately; period guides at the pitch endpoints retain their identities without repeating the frequency. Apply bounds and Cancel appear only while there are uncommitted range edits. Enter and Escape remain available. Desktop panning uses the navigator/arrow keys; touch panning retains directional controls. No musical data, coordinate transform or navigation semantics change.
Pitch zoom and fit controls share the existing view strip at the left of the canvas, eliminating a separate footer row. The full timeline extent is shown only when it differs from the visible bounds, so fitting the entire timeline does not repeat the same numbers.

## Foundation checkpoint

B.01.9e implementation passed all required automated acceptance checks on `5d61d64fa51b2f863f1b8ea8a99903d57a54a8b9`. See [B.01.9e acceptance](https://github.com/NickVuci/XenCore/blob/master/docs/B01_9E_ACCEPTANCE.md) and [rolling UX backlog](https://github.com/NickVuci/XenCore/blob/master/docs/WORKSTATION_UX_BACKLOG.md). The subsequent v0.1.1 version-label update changes packaging metadata only and requires its own successful release workflow. Future work prioritizes musical capabilities over stand-alone piano-roll polish. Physical-device testing remains outstanding.

## Release-blocking audio/playhead synchronization correction

The browser's audio-processing clock leads the sound emitted by the output device. The automatic audible-clock estimate now uses the earlier of the valid timestamp projection and the processing clock minus reported base/output buffering; it does not subtract buffering twice. Native Firefox CI probe logs on 2026-12-03 showed timestamp extrapolation could erase a reported 31.25 ms delay. Stale (>250 ms) and implausibly future (>100 ms) timestamp estimates fall back to reported buffering. This conservative bound may slightly delay the playhead when device-reported buffering overestimates latency. Scheduling, pitch, event onset, envelope and duration are unchanged. The Audio sync disclosure allows additional 0–1000 ms device compensation while stopped/paused, default zero; this is session-only and does not alter saved compositions or audio scheduling. Use it only if the physical output still lags after automatic compensation. Hardware latency (including external/Bluetooth buffering) cannot be measured exactly by the CI browser; physical user verification remains necessary. Regression tests exercise real browser oscillator scheduling with synthetic timestamp/buffer relationships, actual SVG cursor position, calibration reset and unchanged project contents. See the Web Audio API specification (https://www.w3.org/TR/webaudio/#AudioContext) for the distinction between scheduling and output clocks.

## B.02 Xen Rhythm — accepted development branch
See [final milestone](https://github.com/NickVuci/XenCore/blob/master/docs/B02_7_INTEGRATED_RHYTHM.md). The historical B.01 instructions above describe their respective snapshots; current branch supports v1–v4 project files, mixed seconds/beat anchors, exact single or concurrent reference grids, optional independent visibility/snapping/metronomes, additive grouping, weighted and nested subdivisions, and variable tempo. In Rhythm and timing, Set tempo creates a constant map; the variable tempo editor accepts start seconds and one line per exact beat/BPM/interpolation (step, linear-bpm, linear-period; final step). Applying a tempo map leaves seconds-anchored events fixed and re-realizes beat-anchored curves. To use click-only playback, configure a grid, enable Metronome and Click only, set the finite end time in seconds, then use normal transport. The click-only setting is session-local and never adds notes. The 3600 s upper limit is also subject to density/work limits. Grid/tempo edits are undoable and saved; session selectors are not. Existing physical-device limitations remain. Latest verified portable artifact belongs to [workstation run 47430118342](https://github.com/NickVuci/XenStudio/actions/runs/47430118342); historical version label v0.1.1 is unchanged, no new public release declared.

## B.03.6c file and recovery workflow (accepted)
The historical B.01/B.02 file instructions above describe those snapshots. New blank projects save as xen-workstation-v5; legacy v1–v4 and standalone v1/v2 import remains supported, and compatible legacy saves retain their native legacy format (including historical promotion for added tempo/grid structures). Save requests a download and acknowledges that revision only; it does not prove disk durability. File options → Save as v5 explicitly upgrades the working format. Select a legacy target and inspect the loss report before Export separate copy. Lossy export requires confirmation and does not affect the current document, save preference, undo history or dirty state. Native symbolic references, contour displacement, and mixed exact beat/seconds coordinates survive v5 load/save; no new tonal authoring controls are exposed yet.
Recovery opens asynchronously after startup. The current and previous generations are written atomically to IndexedDB, not localStorage. A previous copy is never restored automatically. Select Current generation, Previous generation or Legacy local copy, then Restore working copy; inspect timestamp/dirty metadata. Discard requires confirmation. Legacy localStorage is read-only and an acknowledged fingerprint prevents repeat prompting. Export captured raw records can preserve corrupt wire for diagnosis. If another session wins a write, the losing session keeps its in-memory composition, can manually save, and must explicitly Reconnect recovery before choosing a stored copy or discarding it. If recovery is unavailable, manual files work, and an existing validated legacy local copy can be restored read-only. Acknowledgment failure after in-memory restore does not roll back music. Pagehide/visibility flush is best-effort, not crash-proof. Storage availability, physical quota exhaustion and mobile hardware behavior are not certified. See [B.03.6c](https://github.com/NickVuci/XenCore/blob/master/docs/B03_6C_FILE_RECOVERY.md) for current CI status.

## B.03.6d tonal references (integration candidate)
Open Properties → Tonal references. Add reference includes 12edo, 22edo, 13edt and custom equal divisions; periodic and finite ratio inventories; scale from selected tuning members; exact generator chains; MOS with logarithmic L:s weights and rotation; and duplicate exact sources. Choose an existing stable root or create a new root ID, even at the same frequency. Preview then Apply to commit. Existing loaded temperament sources are preserved, not reconstructed from their sounding pitches. MOS drafts save as exact interval scale recipes, not editable original MOS parameters. New references show by default but are not targets until explicitly chosen. Show and Target per reference/member are independent session-only controls. Snap source Off/Legacy/Tonal determines numerical drawing and movement; empty tonal target set rejects snapping. New events remain absolute. Use Inspect visible coincidences for qualified nominal positions and stable roots, including aliases; dense display does not remove targets. Root edits preview affected references/anchored events, with ghost paths and explicit confirmation. Removal with dependencies is rejected until 6e explicit action controls. Native event binding and per-knot identity are not exposed. See [B.03.6d](https://github.com/NickVuci/XenCore/blob/master/docs/B03_6D_TONAL_REFERENCES.md) for verified results and limitations.

## B.03.6f pitch transformations (integration candidate)
Select one or more events, open Pitch transformations, select Exact interval, Equal division steps, Convert degrees to intervals, Numerical cents, Quantize group by knot, or Retune each knot. Use positive exact ratio or canonical key; ED supports signed steps and arbitrary exact period. Check explicit degree conversion when required. Quantize uses the active Legacy/Tonal snap target and a selected original native knot, applying one common pitch shift. Retune each knot may alter contour geometry; bound events require explicit detach. Preview, inspect affected pitches and identities, then Apply or Cancel; Escape cancels, focused contextual buttons support Space/Enter. Offscreen previews have a diagnostic; adjust view as needed. All actions share native history and v5 storage. No automatic binding or time-anchor conversion. Existing single absolute Retune remains legacy. See [B.03.6f](https://github.com/NickVuci/XenCore/blob/master/docs/B03_6F_TRANSFORMATIONS.md) for actual verification and limitations.


## XenSound instruments

Open **Instrument** to choose and preview a preset. With events selected, **Assign to selection** is one undoable edit. With no selection, **Set project default** changes what unassigned events play. The level control balances a shared instrument instance without changing event amplitude.

**Instrument** opens a side panel (a full-height sheet on narrow screens; drag or arrow-key its left edge to resize). **Browse** searches the XenSound Studio factory bank and earlier presets; arrow keys move, Enter chooses, Space or **Play highlighted** auditions. **Play** has the patch's four macros, output level and A/B compare. **Edit** shows Sources → Filter → Effects and Modulation: wavetables with a cycle editor and WAV import, additive partials as exact ratios or cents with a measured-versus-target view, PM algorithms, and a modulation matrix whose depth is shown at each destination. Ratio controls step by the tonal rail's period. **Library** saves your own patches in this browser, imports and exports patch files and keeps unsaved edits as a draft. Preview a single note, chord, glissando, phrase or the selected events from the bar at the bottom; **Stop** or closing the panel silences previews. When you edit a project instrument that other events share, choose **Update shared instrument** or **Apply to selection as new instance** before applying. See the [XenSound Studio record](https://github.com/NickVuci/XenCore/blob/master/docs/xensound/XENSOUND_STUDIO_ACCEPTANCE.md).

Use **Advanced sound** in Properties for instrument parameters, partials, measured offline spectra, and bus routing. Select one event to open its expression lanes beneath the piano roll. Sound settings are included in saved projects and recovery. If a sample is unavailable, **Locate asset…** accepts mono audio or little-endian float32 PCM that matches the project's SHA-256 manifest. **Use default for affected events** applies an undoable assignment change.

The playhead stops at the last event and playback continues while instrument and effect tails ring. **Stop** clears the tail. See the [XenSound acceptance project set](https://github.com/NickVuci/XenCore/blob/master/docs/xensound/B05_9_ACCEPTANCE.md) for examples.

## Testing Centre and feedback

Open **Test Mode** in the workstation header. The Testing Centre opens the same workstation in a separate scratch tab. Begin with **Quick smoke** or pick a domain, then follow the displayed task on the regular canvas and controls. Automatic checkpoints observe actual edits. Use **Record outcome** to enter what you saw or heard. **Reports** offers JSON, CSV, a text summary, defect import and retest manifests.

Test sessions save locally when browser storage is available. Resuming a task that depends on transient history or audio restarts its fixture and keeps the prior attempt. Recovery exercises open a separate disposable recovery sandbox. Ordinary working copies use their own recovery slot.

**Report feedback** is available in either mode. Review the included diagnostics. Attach the current project or screenshots only if you want them included in the individual defect export. The optional GitHub draft opens for review before posting. See [B.06](https://github.com/NickVuci/XenCore/blob/master/docs/B06_INTEGRATED_EVALUATION.md) for the acceptance matrix and listening method.

## Generalized Tonnetz

Select **Progression** on the [Generalized Tonnetz](https://generalizedtonnetz.nickvuci.com/), tap the triangles in order, then choose **XenStudio**. In the new tab press **Play**. Tap a track number to switch editing tracks. Tap **Bass** or **Chords** to open that track’s settings. Both play together. Tap **M** to mute either part or drag its slider to adjust volume without switching. Swipe the strip sideways for more tracks. The mix applies to playback and stereo WAV downloads. Loading a project resets these session controls. Save the project in XenStudio to keep further edits. The link always opens the original sequence. Tonnetz sessions use a separate recovery database from the standalone editor.

The initial top-level URL fragment `#tonnetz=` contains URI-encoded JSON `[1, edo, referenceHz, bpm, rows]`. Each row is `[rootDegree, diagonalSteps, rightSteps, bassVertex, eighthNotes]`. The three pitches are root, root + diagonal and root + right. The zero-based bass vertex selects a pitch class two octaves below the reference octave. All notes have degree and beat anchors. The link is an import format only. Standard project files use the existing schema.

Generalized Tonnetz 1.0 also sends `[2, kind, equave, referenceHz, bpm, rows]`. When kind is an integer (1–311 equal divisions) or `"ji"`, each row is `[eighthNotes, bassIndex, ...pitchClasses]`. Pitch classes are zero-based degrees or reduced ratio strings. The first vertex defines the upper voicing. Lower classes rise by one equave. The bass is the chosen class lowered a whole number of equaves, aiming for two octaves. For `"hz"` the row is `[eighthNotes, bassHz, ...upperHz]` with the voicing already applied. This preserves the sound of continuously tuned temperaments and large ratios as editable absolute pitches. All three forms keep beat anchors. The receiver accepts at most 128 steps with 16 upper voices per step.

Version 3 sends named pitch targets and separate voices: `[3, divisions, period, referenceHz, bpm, targets, voices]`. Each target is `[step, name]`, where the step counts from the root within one period and step 0 must be present. Each voice is `[trackName, notes]`, and each note is `[startEighth, eighthNotes, step]`, where the step may lie in any period but must land on a target. The link opens with the equal division as its tuning and the targets as its scale, so drawing snaps to them. Every voice becomes a track. The receiver accepts at most 16 voices, 1024 notes per voice and names of 32 characters.

## Note names

A tuning member can carry a label. XenStudio shows it in the pitch gutter in place of the step and on the degree buttons of the tuning rail. A label that is a name, not a ratio, also stands beside each note bound to that member, and beside a free note that lies exactly on a drawn target of that name. Labels are saved in the project file and survive scale and root changes. Choosing another tuning removes them. The font `Secor Signs` in `style.css` supplies the Sagittal signs for 72-EDO and the signs of George Secor's 1975 notation. Its licence is in `SECOR-SIGNS-OFL.txt`.
