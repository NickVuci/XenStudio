// Browser engines for the browser suites: XEN_BROWSERS=chromium,firefox,webkit (default chromium,
// like XenSound's). The nightly run covers all three.
const known = ['chromium', 'firefox', 'webkit'];
export function engines() {
  const list = (process.env.XEN_BROWSERS ?? 'chromium').split(',').map(s => s.trim()).filter(Boolean);
  for (const name of list) if (!known.includes(name)) throw new Error('Unknown browser engine in XEN_BROWSERS: ' + name);
  if (!list.length) throw new Error('XEN_BROWSERS selects no browser engine');
  return known.filter(name => list.includes(name));
}
