// Browser engines for the workstation browser scripts. XEN_BROWSERS=chromium,firefox,webkit
// (default: all three, so local `npm run verify -- --browser` keeps full engine coverage).
// Routine CI runs pass XEN_BROWSERS=chromium; nightly, full and release-candidate runs use all three.
const known = ['chromium', 'firefox', 'webkit'];
export function engines() {
  const list = (process.env.XEN_BROWSERS ?? known.join(',')).split(',').map(s => s.trim()).filter(Boolean);
  for (const name of list) if (!known.includes(name)) throw new Error('Unknown browser engine in XEN_BROWSERS: ' + name);
  if (!list.length) throw new Error('XEN_BROWSERS selects no browser engine');
  return known.filter(name => list.includes(name));
}
