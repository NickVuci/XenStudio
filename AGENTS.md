# Working on XenStudio

For people and coding assistants. If something here stops being true, fix it in the same change.

## What this repository owns

The app around the piano roll: panels, menus, transport controls, files and recovery, the instrument
browser, the microphone, lessons and Tonnetz links. This is the place for fast iteration, so its own check
is short. It builds on [XenCore](https://github.com/NickVuci/XenCore) (maths, music, rhythm, playback
position) and [XenSound](https://github.com/NickVuci/XenSound) (everything you hear).

Two things live here only until they move out. **They are strict:** other people's saved work and every
future use of the roll depend on them.

- **The musical model, going to XenCore:** `pitch-envelope`, `pitch-document`, `pitch-document-session`,
  `pitch-workstation-session`, `native-canvas-edit`, `rhythm-document`, `tracks-document`,
  `guides-document`, `sound-document`, `pitch-adapter`, `pitch-range`, `tonal-reference`,
  `event-identity`, `pitch-transform`, `tempo-editor`, `transactional-recovery`,
  `pitch-recovery-session`, `midi-export` and every `*-model`.
- **The piano roll, going to its own XenRoll repository:** `canvas-host`, `selection`, `precision`,
  `viewport`, `navigator`, and the drawing, gestures, selection and keys in `app`.

Modules are in `apps/workstation/`. Don't add musical logic to a panel: put it in the model, or in XenCore.

## What it may import

XenCore through each package's `index.mjs`, and XenSound through its five entry points (a test enforces
this). Both are copied in at install from the commits pinned in `package.json`; never edit the copies in
`packages/` and `public/`. No npm package at run time.

Two doors are open to the outside. Keep both working: lessons frame `/XenStudio/?xen-lesson=<id>` and call
`openXenStudioLesson`, and other pages link to `/XenStudio/#tonnetz=…`
([formats](apps/workstation/README.md#generalized-tonnetz)).

## Test

```sh
npm ci
npm test                                  # Node tests, about 10 seconds
npm run build:site && npm run test:smoke  # the built app in Chromium, a few seconds
npm run test:roll                         # the strict piano-roll suite, several minutes
```

The browser tests need `npx playwright install chromium` once.

## Ship

- **Most changes: commit to `main` and push.** CI runs the first two lines above and puts the Studio live
  at <https://nickvuci.github.io/XenStudio/>, for lessons too, in about a minute. Nothing else to do.
- **A change to a strict file: open a pull request** and merge when both of its checks are green. The
  second one is the piano-roll suite.
- **Every night** the slow checks run: endurance, long audio renders, Firefox and WebKit. They never block a
  push. If the last run is red, look at it before starting something new.

To pick up a newer XenCore or XenSound, change its commit in `package.json`, run `npm install`, commit
both manifests and open a pull request.
