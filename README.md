# XenStudio

XenStudio is a browser-based studio for writing, tuning, recording and exporting xenharmonic music. It is the app around three libraries: [XenCore](https://github.com/NickVuci/XenCore) for mathematics, musical data, rhythm, transport and the project itself, [XenSound](https://github.com/NickVuci/XenSound) for everything you hear, and [XenRoll](https://github.com/NickVuci/XenRoll) for the piano roll. Until 12 December 2026 the whole app was called XenRoll. That name is now the roll's alone.

**[Open XenStudio](https://nickvuci.github.io/XenStudio/)** · [Listening Lab](https://nickvuci.github.io/XenStudio/listening/), ten test projects to hear on any device

## Run locally

With Node.js 22 or newer and Python 3, run `npm ci` followed by `npm start`. Open the printed URL. The app's source is in [apps/workstation](apps/workstation/README.md). Run `npm run build` to produce a portable, self-contained `dist/workstation/index.html` that opens offline. How to test and ship a change: [AGENTS.md](AGENTS.md).

## Compatibility

Every push to `main` that passes its check goes live at `https://nickvuci.github.io/XenStudio/`, the one address that lessons, Tonnetz links and people use. The earlier address, `/XenCore/workstation/`, forwards here with its query and fragment. Both are on the same origin, so projects, recovery copies and settings carry over. XenStudio keeps the project format, recovery database and settings keys. It accepts original and tuned XenRoll recording names as well as new XenStudio WAVs. Both `openXenStudioLesson` and `openXenRollLesson` are available in lesson mode.

## Updating dependencies

XenCore, XenSound and XenRoll are ordinary npm packages, installed from their Git repositories at the versions pinned in package.json. `npm run libraries` moves them to their newest releases, and `npm run libraries -- ../XenCore ../XenRoll` tries copies of your own. All of them share one XenCore.

Measurement and A/B listening renders pass `outputLimiter: false`; the WAV export keeps XenSound's output stage, so it sounds like playback, and trims its delay.

Every instrument plays on XenSound's hybrid engine, apart from the plain reference sine. The pickers offer the reference sine and the hybrid bank, whose Classic and Spectral families keep the older presets under their original IDs. A project saved with an older instrument (subtractive, additive, FM, PM or sample) opens and saves byte for byte. XenSound converts it to its hybrid patch when it plays. Opening such an instrument in the Instrument panel shows that conversion, and applying it stores the hybrid instrument under the same ID as one undoable edit.

[Earlier history in XenCore](https://github.com/NickVuci/XenCore/tree/c73a77e0e0b786eff26a3fd29f3074281a7e2214/apps/workstation)
