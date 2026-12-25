// Audio on touch devices (found on an iPhone): a phone refuses to start audio from a held touch, so
// drawing before sound had started waited 5 s and reported "Audio initialization timed out". Sound now
// starts from a Turn on sound button shown on arrival; touch strokes never try to start audio.
//
// Desktop Chromium does not enforce the phone rule for touches, so it is modelled by an init script:
// an AudioContext starts suspended, and resume() works only within 1 s of a lift, click or key press
// (WebKit's activation window); otherwise its promise waits until the context runs. Touches are real
// CDP touch events.
//   arrival       the button is shown (in the middle of the canvas);
//   before        a touch stroke says sound is off and never times out;
//   button        a tap on it starts audio and hides it;
//   after         strokes keep audio running, with no error.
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
  // Gesture-required autoplay, as on phones: the app's load-time probe then shows the button.
  const browser = await playwright.chromium.launch({headless: true, args: ['--autoplay-policy=user-gesture-required']});
  const context = await browser.newContext({hasTouch: true, viewport: {width: 900, height: 900}});
  await context.addInitScript(phoneActivationModel);
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const r = {};
  try {
    await page.goto(url);
    await page.locator('#status').filter({hasText: 'Ready.'}).waitFor();
    const cdp = await context.newCDPSession(page);
    const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: points});
    const state = () => page.evaluate(() => ({audio: window.__audioContexts?.at(-1)?.state ?? 'none',
      status: document.getElementById('status').textContent, button: !document.getElementById('enable-sound').hidden}));
    async function stroke(holdMs, dy = 0) {
      const box = await page.locator('#canvas').boundingBox();
      // Clear of the Turn on sound button in the middle of the canvas.
      const x = box.x + box.width * 0.15, y = box.y + box.height * 0.8 + dy;
      await touch('touchStart', [{x, y}]);
      for (let i = 1; i <= 4; i++) { await page.waitForTimeout(holdMs / 5); await touch('touchMove', [{x: x + i * 15, y}]); }
      await page.waitForTimeout(holdMs / 5);
      const held = await state();
      await touch('touchEnd', []);
      return held;
    }
    r.arrival = await state();
    // On a phone, what opens over the notes is not covered by the button.
    await page.setViewportSize({width: 402, height: 760});
    await page.locator('#file-menu-tab').tap();
    await page.locator('#midi-options > summary').tap();
    r.overPanel = await page.evaluate(() => {
      const p = document.querySelector('#midi-options .menu-body').getBoundingClientRect(), b = document.getElementById('enable-sound').getBoundingClientRect();
      const y = (Math.max(p.top, b.top) + Math.min(p.bottom, b.bottom)) / 2, over = document.elementFromPoint(b.x + b.width / 2, y);
      return {meet: Math.min(p.bottom, b.bottom) > Math.max(p.top, b.top) + 4, button: !!over?.closest('#enable-sound')};
    });
    await page.locator('#midi-options > summary').tap();
    await page.locator('#file-menu-tab').tap();
    await page.setViewportSize({width: 900, height: 900});
    r.beforeHeld = await stroke(1500);
    await page.waitForTimeout(5500);   // past the 5 s start-up limit
    r.before = await state();
    const b = await page.locator('#enable-sound').boundingBox();
    await touch('touchStart', [{x: b.x + b.width / 2, y: b.y + b.height / 2}]);
    await touch('touchEnd', []);
    await page.waitForFunction(() => window.__audioContexts?.at(-1)?.state === 'running', null, {timeout: 5000}).catch(() => {});
    await page.waitForTimeout(700);
    r.button = await state();
    await stroke(1500, -40);
    await page.waitForTimeout(1000);
    r.after = await state();
    // Restore a cached page after the activation window expires. The simulated phone
    // blocks automatic resume, so a tap must open a working graph in this same page.
    await page.waitForTimeout(1100);
    await page.evaluate(async()=>{
      window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
      await window.__audioContexts.at(-1).suspend();
      window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    });
    await page.waitForFunction(()=>window.__audioContexts.at(-1).state==='closed',null,{timeout:5000});
    await page.locator('#enable-sound').tap();
    await page.waitForFunction(()=>window.__audioContexts.at(-1).state==='running' &&
      window.__audioContexts.at(-1).currentTime>0 && document.getElementById('enable-sound').hidden);
    r.returned = await state();
  } finally { await browser.close(); }
  log('Touch audio: ' + JSON.stringify(r));
  assert.ok(r.arrival.button, 'the Turn on sound button is shown on arrival');
  assert.deepEqual(r.overPanel, {meet: true, button: false}, 'an open panel lies over the button');
  assert.notEqual(r.beforeHeld.audio, 'running', 'a touch stroke does not start audio (the newest context is the load-time probe, closed)');
  assert.match(r.beforeHeld.status, /^Sound is off: tap Turn on sound/, 'a touch stroke before sound says so: ' + r.beforeHeld.status);
  assert.doesNotMatch(r.before.status, /timed out/, 'no start-up timeout: ' + r.before.status);
  assert.equal(r.button.audio, 'running', 'tapping the button starts audio');
  assert.equal(r.button.button, false, 'the button hides once sound is on');
  assert.equal(r.after.audio, 'running');
  assert.notEqual(r.after.status.startsWith('Audition:'), true, 'no audition error after sound is on: ' + r.after.status);
  return r;
}
