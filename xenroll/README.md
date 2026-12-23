# XenRoll

The piano roll: the notes and curves of a XenCore project over time and pitch. It is moving out of
XenStudio's `app.mjs` in three steps, and then to a repository of its own.

- **Here now:** the view (zoom, pan, fit, overview bars), and everything that is drawn: ruler, rhythm and
  tuning guides, pitch labels, notes, names, playhead, and drawings a page adds with `addOverlay`.
- **Next:** gestures (draw, move, resize, erase, pinch, snapping).
- **Then:** selection, clipboard and keys. Until then XenStudio keeps those and hands them over as `live`.

It uses XenCore and nothing else; `tests/boundary.test.mjs` checks that. Colours and fonts come from the page.
`index.mjs` lists what a page may import. Everything else can change without notice.
