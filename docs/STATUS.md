# XenStudio: where it stands

Updated 31 December 2026. The [master plan](https://github.com/NickVuci/IntroToXen/blob/main/PROJECT_GUIDE.md) has the order of work for the whole platform. This page has what is open in the Studio. What it can do is in the [guide](GUIDE.md), and what is underneath is in the pages of [XenCore](https://github.com/NickVuci/XenCore/blob/master/docs/ROADMAP.md), [XenSound](https://github.com/NickVuci/XenSound/blob/main/docs/STATUS.md) and [XenRoll](https://github.com/NickVuci/XenRoll#readme).

XenStudio has no version numbers. Every push to `main` that passes its check is live a minute later.

## Open

1. **Try it on real devices.** Nobody has written down a result yet for an iPhone, an Android phone or Safari on a Mac, for how it sounds, or for MIDI in a DAW. The [checklist](DEVICE_CHECKLIST.md) says what to do. In the master plan this is the hands-on session of phase 0.
2. **Work through the [Testing Centre](TESTING_CENTRE.md)**: **Quick smoke** first, then the listening, composition and performance tasks. The tasks exist, and nobody has done them yet.
3. **Decide about the redesign that was taken back.** Two commits of 12 December 2026 (`d4d788c` and `1ee2d4f` in XenCore's history) changed the look further, and were undone the same day. Keep any part of them?
4. **Lessons** (phase 3 of the master plan): a view that any lesson can set up with its own scale, hidden panels and report back, and the 15-limit scale builder from IntroToXen's old Studio.
5. **HexBoard** shows the tuning and plays from a real board. [Layout & export](GUIDE.md#layout--export) previews generated scales, places period copies and exports a tuning bundle for the companion app. Advanced layouts stay in the session. Songs keep their quick layout. For Miracle the Studio has Wilson's grid and a list of chords that works both ways with the board. Other temperaments with a period of an octave have theirs too, worked out rather than sorted by hand, and use the general layouts. It can practise a piece, step by step or in time, and grades it. The grades of the fingerings and the windows for being on time haven't been tried with real hands. Next is recording what is played.
6. **Temperaments.** Temperament, tuning and scale are separate choices, and notes keep their place. You can make your own from commas or two equal divisions, and hear a comma as a progression that drifts when it is just. Open: chords for periods shorter than an octave, and names for the scales of others than Miracle.
7. **GitHub's actions** warn that their version (`@v4`) is old. They still run. The other repositories have the same.

## To look at after using it for real

These are guesses, not faults. Write down what gets in the way before changing anything.

| No. | Question |
| --- | --- |
| UX-001 | How quickly can you write, edit and find your way in an actual piece? |
| UX-002 | Are the pitch and time controls in the right place, on narrow screens and with extreme ranges? |
| UX-003 | Touch: size of the targets, pinching, dragging a box, adding to a selection |
| UX-004 | Do the selection's settings, the lists of references and the focus view hold up as more is added? |
| UX-005 | Tooltips: too many, badly placed, or not reachable by keyboard and screen reader? |
| UX-006 | Is the playhead in time with the sound on different devices, and does recovery work where storage is restricted? |
| UX-007 | The layout as a whole: where panels are, what is said twice, empty space |
| UX-008 | One finished look: type, icons, themes |

Something wrong with pitch or time, or that loses work, is fixed at once. Something that blocks writing music is fixed with the feature it belongs to. The rest waits for this list.

## Older records

Labels in comments and tests, such as `B.07.4`, `B07-D07` or `R-023`, point to the records of how each part was built. They are in [XenCore at v0.1.1](https://github.com/NickVuci/XenCore/tree/v0.1.1/docs): `B.07.4` is the file that begins `B07_4`, and the decisions and requirements about rhythm are in [B07_1](https://github.com/NickVuci/XenCore/blob/v0.1.1/docs/B07_1_XEN_RHYTHM_SPECIFICATION.md).
