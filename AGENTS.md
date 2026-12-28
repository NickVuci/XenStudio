# Working on XenStudio

For people and coding assistants. If something here stops being true, fix it in the same change.

## What this repository owns

The app around the piano roll: panels, menus, transport controls, files and recovery, the instrument
browser, the microphone, lessons and Tonnetz links. This is the place for fast iteration, so its own check
is short. Everything underneath comes from three libraries with strict tests of their own:

- [XenCore](https://github.com/NickVuci/XenCore): maths, music, rhythm, playback position, and the project
  itself: its file format, every edit, undo, recovery, tracks, guides, tuning and MIDI export.
- [XenSound](https://github.com/NickVuci/XenSound): everything you hear, including how a project plays and
  how it exports to WAV.
- [XenRoll](https://github.com/NickVuci/XenRoll): the piano roll itself: notes, guides, tools, gestures,
  snapping, selection, clipboard, zoom and the overview bars.

The page is `index.html`, and its modules and styles are in `src/`. Don't add musical logic to a panel: put it
in XenCore. Words, colours and sizes belong here. Something new on the roll, like chords or a spectrum, also
belongs here, as an [overlay or a lane](https://github.com/NickVuci/XenRoll#drawing-on-it) that the app adds. It
only goes into XenRoll if every page would want it.

Up to 600 px wide the Studio has a layout of its own: `src/phone.css` and `src/phone.mjs`. It only rearranges what the
wider page has, so add a control to the page first and then give it a place there.

Colours come from the Nick Vuci palette at the top of `src/style.css`, light and dark. Use its names, like
`--accent`, `--title` or `--alert`, not a colour of your own.

## What it may import

XenCore as `xencore`, `xencore/music`, `xencore/rhythm`, `xencore/transport` and `xencore/project`.
XenSound as `@nickvuci/xensound/engine`, `/instruments`, `/synthesis`, `/offline`, `/analysis` and
`/project`. XenRoll as `xenroll`. Nothing else in them can be imported; `index.html` links XenRoll's stylesheet.
No other npm package at run time.

Two doors are open to the outside. Keep both working: lessons frame `/XenStudio/?xen-lesson=<id>` and call
`openXenStudioLesson`, and other pages link to `/XenStudio/#tonnetz=…`
([formats](docs/GUIDE.md#generalized-tonnetz)).

## Documents

`docs/` says what is true now: the [guide](docs/GUIDE.md) for people who use the Studio, and its
[status](docs/STATUS.md). When you change what someone sees or does, change the guide with it. What you did and
how you tested it goes in the commit, not in a new file.

## Test

```sh
npm ci
npm test                                  # Node tests, a few seconds
npm run build:site && npm run test:smoke  # the built app in Chromium, a few seconds
npm run test:studio                       # every panel, playback and file in the app, several minutes
```

The browser tests need `npx playwright install chromium` once.

## Ship

- **To try something first: push it to `dev`,** then run `bash .github/publish-pages.sh` from the checkout. In a minute
  or two it is at <https://nickvuci.github.io/XenStudio/dev/>, with `main` unchanged at the root. It keeps its own
  working copies, apart from the live Studio's. `dev` may use a branch of a library, by its commit. Before it goes to
  `main`, that branch is released and `package.json` pinned to the release.
- **To put something live: commit to `main` and push,** wait for the check, about a minute, and run the same script. It is
  then at <https://nickvuci.github.io/XenStudio/>, for lessons too.
- The script works as in IntroToXen: it builds both **remote** branches, checks them, and pushes the result as
  `gh-pages`. Running it with no changes is safe. Never merge `gh-pages` into anything. GitHub Pages has to be set to
  **Deploy from a branch → gh-pages → / (root)**.
- **Moving to other versions of the libraries: open a pull request** and merge when its checks are green. The
  whole app is then tried in Chromium, Firefox and WebKit, about 5 minutes.
- **Every night** the same runs on `main`, with the one-file app opened from disk. It never blocks a push. If the
  last run is red, look at it before starting something new.

## Change a library too

```sh
npm run libraries                           # move to the newest release of XenCore, XenSound and XenRoll
npm run libraries -- ../XenCore ../XenRoll  # or try your own copies first; npm ci undoes this
```

The first one changes `package.json` and `package-lock.json`: test, commit both and open a pull request.
When something needs a change in a library, make it there, try it here with the second line, and release it
there first.
