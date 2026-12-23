# The Testing Centre

Open XenStudio with `?xen-tests=1` (<https://nickvuci.github.io/XenStudio/?xen-tests=1>) and it has 31 guided tasks beside the roll. It is not in the ordinary menus. A person does what each task asks with the ordinary controls. The Centre watches what the app really did, and asks what they saw, heard and thought. It exists for what automated tests can't tell: whether something can be found, whether it feels right, and how it sounds.

The code is in `src/evaluation/`: the tasks in `catalogue.mjs`, their starting projects in `fixtures.mjs`, the checking in `engine.mjs`, the A/B listening in `listening.mjs`, the reports in `report.mjs`, and the panel in `ui.mjs`.

## What it guarantees

- **Your work is separate.** Test Mode is fixed when the page opens, and never touches your project or its recovery copy. Recovery tasks open a further tab with a store of their own.
- **A pass needs evidence.** Eight tasks have checkpoints that are met only by an actual change in the project, such as an undo that brings back exactly the note from before. A step that didn't happen stays open. Everything else is for the person to judge, and is marked as such.
- **Expected values are written out** in the catalogue, not worked out by the code being tested.
- **Nothing is sent by itself.** A report stays in the browser until someone exports it. The GitHub draft opens for review first. A project or screenshot goes along only if you attach it.
- **Listening is fair.** Both clips of a pair have the same notes and the same measured level, and which is A and which is B is drawn from a seed that the report records.

A session is kept in the browser and can be resumed. A task about undo history or sound starts over when resumed, and the earlier attempt is kept. Reports are JSON (`xencore-evaluation-report`, version 1), CSV or a short text. A defect can be exported alone, and a **Retest manifest** lists the tasks to repeat on a later version.

## What the tasks cover

| Area | What it is about | Tasks |
| --- | --- | --- |
| FREE | Drawing, stretching, numeric edits, groups, undo | FREE-GLIDE, FREE-EDIT |
| VIEW | Fit, zoom, pan, focus, ruler, shortcuts | UX-FIT, VIEW-NAV |
| MATH | Equal divisions, ratios, scales and modes, other periods, temperaments | TONAL-22, MATH-REFS, COMPOSE-22, COMPOSE-13 |
| IDENTITY | Binding notes to degrees, roots, what follows a change | TONAL-IDENTITY, COMPOSE-JI |
| TX | Exact transposition, cents, quantizing, retuning with a preview | TONAL-TX |
| RHYTHM | Lanes, phase, groupings, snap and click, tempo, anchoring | RHYTHM-TEMPO, RHYTHM-GRIDS, COMPOSE-RHYTHM |
| TRANSPORT | Play, pause, seek, stop, delay, interruptions | AUDIO-PLAY, AUDIO-TRANSPORT, SOUND-MIX |
| SYNTH | Choosing, editing and sharing instruments, missing samples | AUDIO-PLAY, STUDIO-APPLY, SOUND-ENGINES, STUDIO-EDIT, STUDIO-SHARED, LISTEN-STUDIO, LISTEN-TIMBRE |
| STUDIO | The Instrument panel | STUDIO-APPLY, STUDIO-EDIT, STUDIO-SHARED, STUDIO-MOBILE, LISTEN-STUDIO |
| SPECTRUM | Partials, and spectra made from a tuning | SOUND-SPECTRUM, STUDIO-EDIT, LISTEN-TIMBRE |
| EXPRESSION | Automation and modulation | SOUND-EXPRESSION |
| MIX | Levels, buses, effects | SOUND-MIX |
| FILE | Saving, opening, refusing a bad file | FILE-ROUNDTRIP |
| RECOVERY | Working copies, conflicts between tabs, blocked storage | RECOVERY-PHYSICAL |
| ACCESS | Keyboard, focus, touch, contrast, labels | UX-FIT, ACCESS-TOUCH, STUDIO-MOBILE |
| CAPACITY | 200 notes with 2,000 curve points, editing and scrolling speed | PERF-CAPACITY |
| DELIVERY | The site and the one-file app on real devices | DEVICE-DELIVERY |
| MUSIC | Whether it helps to write music | COMPOSE-22, COMPOSE-JI, COMPOSE-RHYTHM, COMPOSE-13, LISTEN-STUDIO, LISTEN-TIMBRE |

`tests/evaluation.test.mjs` checks the catalogue and that wrong evidence can't pass a task. `tests/evaluation-browser.mjs` does the tasks with checkpoints in the real app. Neither says anything about how it feels or sounds: that needs a person, and the [device checklist](DEVICE_CHECKLIST.md) needs real devices.
