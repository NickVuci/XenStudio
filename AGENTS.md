# Working on XenStudio

For people and coding assistants. If something here stops being true, fix it in the same change.

## What this repository owns

The app around the piano roll: panels, menus, transport controls, files and recovery, the instrument
browser, the microphone, lessons and Tonnetz links. This is the place for fast iteration, so its own check
is short. Everything underneath comes from two libraries with strict tests of their own:

- [XenCore](https://github.com/NickVuci/XenCore): maths, music, rhythm, playback position, and the project
  itself: its file format, every edit, undo, recovery, tracks, guides, tuning and MIDI export.
- [XenSound](https://github.com/NickVuci/XenSound): everything you hear, including how a project plays and
  how it exports to WAV.

One thing lives here only until it moves to its own repository, and **it is strict**: the piano roll, in
[`xenroll/`](xenroll/README.md). It uses XenCore and nothing else, not even another file of this repository.
The app uses it through `xenroll/index.mjs`, as any page would. Something new on the roll, like chords or a
spectrum, is an overlay or a lane that the app adds; it only goes into `xenroll/` if every page would want it.

The app's modules are in `apps/workstation/`. Don't add musical logic to a panel: put it in XenCore. Words,
colours and sizes belong here.

## What it may import

XenCore as `xencore`, `xencore/music`, `xencore/rhythm`, `xencore/transport` and `xencore/project`.
XenSound as `@nickvuci/xensound/engine`, `/instruments`, `/synthesis`, `/offline`, `/analysis` and
`/project`. Nothing else in them can be imported. No other npm package at run time.

Two doors are open to the outside. Keep both working: lessons frame `/XenStudio/?xen-lesson=<id>` and call
`openXenStudioLesson`, and other pages link to `/XenStudio/#tonnetz=…`
([formats](apps/workstation/README.md#generalized-tonnetz)).

## Test

```sh
npm ci
npm test                                  # Node tests, a few seconds
npm run build:site && npm run test:smoke  # the built app in Chromium, a few seconds
npm run test:roll                         # the roll on an empty page, strict, a few seconds
npm run test:studio                       # every panel, playback and file in the app, several minutes
```

The browser tests need `npx playwright install chromium` once.

## Ship

- **Most changes: commit to `main` and push.** CI runs the first two lines above and puts the Studio live
  at <https://nickvuci.github.io/XenStudio/>, for lessons too, in about a minute. Nothing else to do.
- **A change to `xenroll/` or to the libraries: open a pull request** and merge when its checks are green:
  the roll in Chromium, Firefox and WebKit, and the whole app in Chromium.
- **Every night** all of it runs in Chromium, Firefox and WebKit, with the one-file app opened from disk. It
  never blocks a push. If the last run is red, look at it before starting something new.

## Change a library too

```sh
npm run libraries                            # move to the newest release of XenCore and XenSound
npm run libraries -- ../XenCore ../XenSound  # or try your own copies first; npm ci undoes this
```

The first one changes `package.json` and `package-lock.json`: test, commit both and open a pull request.
When something needs a change in XenCore or XenSound, make it there, try it here with the second line, and
release it there first.
