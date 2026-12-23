# XenRoll

The piano roll: the notes and curves of a XenCore project over time and pitch. It is moving out of
XenStudio's `app.mjs` in three steps, and then to a repository of its own.

- **Here now:** everything that is drawn, the view (zoom, pan, fit, overview bars), and everything the
  pointer does: draw, move, resize, erase, choose, scrub, pinch, with snapping in time and pitch.
- **Next:** clipboard and keys. Until then XenStudio has those.

It uses XenCore and nothing else; `tests/boundary.test.mjs` checks that. Colours and fonts come from the page.
`index.mjs` lists what a page may import. Everything else can change without notice.
