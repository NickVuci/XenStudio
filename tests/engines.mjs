// Browser engines for the browser suites: XEN_BROWSERS=chromium,firefox,webkit (default chromium,
// like XenSound's). The nightly run covers all three.
const known = ['chromium', 'firefox', 'webkit'];
export function engines() {
  const list = (process.env.XEN_BROWSERS ?? 'chromium').split(',').map(s => s.trim()).filter(Boolean);
  for (const name of list) if (!known.includes(name)) throw new Error('Unknown browser engine in XEN_BROWSERS: ' + name);
  if (!list.length) throw new Error('XEN_BROWSERS selects no browser engine');
  return known.filter(name => list.includes(name));
}

// Firefox and WebKit differ from the Chromium runs in two ways that are not what the suites test:
// - Like phones, they show a Turn on sound button over the middle of the roll until it is pressed. The
//   app's check at load is answered "sound may start by itself", as it is in Chromium. The button has its
//   own test, touch-audio-browser.mjs.
// - WebKit reports a layout notice as a page error. "ResizeObserver loop completed" only means that a
//   resize needed one more frame.
export function likeChromium(browser) {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async options => {
    const context = await newContext(options);
    await context.addInitScript(() => {
      const Native = window.AudioContext ?? window.webkitAudioContext;
      let check = true;
      window.AudioContext = new Proxy(Native, {construct(target, args, newTarget) {
        const made = Reflect.construct(target, args, newTarget);
        if (check) { check = false; Object.defineProperty(made, 'state', {value: 'running'}); }
        return made;
      }});
      window.addEventListener('error', e => {
        if (e.message?.startsWith('ResizeObserver loop')) { e.preventDefault(); e.stopImmediatePropagation(); }
      });
    });
    return context;
  };
  return browser;
}
