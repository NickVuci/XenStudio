// Audio on touch devices (found on an iPhone): a phone lets a touch start audio only when the finger
// lifts. pointerup and touchend are activation-triggering for touches; pointerdown is not. Drawing a
// note before audio had ever started used to try only on pointerdown, wait 5 s, and report "Audio
// initialization timed out" while nothing retried when the finger lifted.
//
// Desktop Chromium does not enforce this for touches, so the phone rule is modelled by an init script:
// an AudioContext starts suspended, and resume() works only within 1 s of a lift, click or key press
// (WebKit's activation window); otherwise its promise waits until the context runs.
// navigator.userActivation reports the model. Touches are real CDP touch events.
//   short stroke  touch, drag, lift: audio runs right after the lift, with no error;
//   long hold     the first touch held past the 5 s start-up limit: the status says to lift the
//                 finger (not a permission or device failure), and audio runs once it lifts.
import assert from 'node:assert/strict';

const phoneActivationModel = () => {
  const Native = window.AudioContext || window.webkitAudioContext;
  if (!Native) return;
  let until = 0, ever = false;
  const activate = e => {
    if (e.type === 'pointerdown' && e.pointerType !== 'mouse') return;
    ever = true; until = performance.now() + 1000;
  };
  for (const type of ['pointerup', 'touchend', 'click', 'keydown', 'pointerdown']) window.addEventListener(type, activate, true);
  const active = () => performance.now() < until;
  Object.defineProperty(navigator, 'userActivation', {configurable: true, get: () => ({hasBeenActive: ever, isActive: active()})});
  window.__audioContexts = [];
  const Model = function (...args) {
    const c = new Native(...args), resume = c.resume.bind(c);
    if (!active()) c.suspend();
    c.resume = () => active() ? resume()
      : new Promise(r => { const on = () => { if (c.state === 'running') { c.removeEventListener('statechange', on); r(); } }; c.addEventListener('statechange', on); });
    window.__audioContexts.push(c);
    return c;
  };
  Model.prototype = Native.prototype;
  window.AudioContext = Model;
  if (window.webkitAudioContext) window.webkitAudioContext = Model;
};

export async function verifyTouchAudioUnlock(playwright, url, {log = console.log} = {}) {
  const browser = await playwright.chromium.launch({headless: true});
  const results = {};
  try {
    for (const [name, holdMs] of [['short', 700], ['long', 6000]]) {
      const context = await browser.newContext({hasTouch: true, viewport: {width: 900, height: 900}});
      await context.addInitScript(phoneActivationModel);
      const page = await context.newPage();
      page.setDefaultTimeout(30000);
      try {
        await page.goto(url);
        await page.locator('#status').filter({hasText: 'Ready.'}).waitFor();
        const box = await page.locator('#canvas').boundingBox();
        const x = box.x + box.width * 0.45, y = box.y + box.height * 0.5;
        const cdp = await context.newCDPSession(page);
        const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: points});
        await touch('touchStart', [{x, y}]);
        for (let i = 1; i <= 5; i++) { await page.waitForTimeout(holdMs / 6); await touch('touchMove', [{x: x + i * 12, y}]); }
        await page.waitForTimeout(holdMs / 6);
        const whileHeld = await page.evaluate(() => ({state: window.__audioContexts?.[0]?.state ?? 'none',
          status: document.getElementById('status').textContent, active: navigator.userActivation.hasBeenActive}));
        await touch('touchEnd', []);
        await page.waitForFunction(() => window.__audioContexts?.[0]?.state === 'running', null, {timeout: 3000}).catch(() => {});
        // Long enough for the old 5 s start-up timeout to have fired after the first touch.
        if (name === 'short') await page.waitForTimeout(5500);
        const after = await page.evaluate(() => ({state: window.__audioContexts?.[0]?.state ?? 'none',
          status: document.getElementById('status').textContent}));
        results[name] = {whileHeld, after};
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
  log('Touch audio unlock: ' + JSON.stringify(results));
  const {short, long} = results;
  assert.equal(short.whileHeld.active, false, 'the held touch is not a user activation (the phone rule is modelled)');
  assert.notEqual(short.whileHeld.state, 'running', 'audio cannot start while the first touch is held');
  assert.equal(short.after.state, 'running', 'audio runs once the first touch lifts');
  assert.doesNotMatch(short.after.status, /timed out/, 'no start-up timeout after a lifted touch: ' + short.after.status);
  assert.match(long.whileHeld.status, /^Lift your finger to turn on sound/, 'a long first hold explains itself: ' + long.whileHeld.status);
  assert.equal(long.after.state, 'running', 'audio runs once the long touch lifts');
  return results;
}
