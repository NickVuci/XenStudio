// The one browser check every push waits for: does the built Studio work at all? A few seconds.
//   npm run build:site && npm run test:smoke
// It opens dist/pages at the published address, with no network: start, draw, play, save, clear,
// load, open a lesson, open a Tonnetz link, update itself, and keep the preview of dev apart from
// the live app. How the piano roll behaves in detail is browser.mjs's job (pull requests and every
// night), not this file's.
import assert from 'node:assert/strict';
import {access, readFile} from 'node:fs/promises';
import {resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const site = fileURLToPath(new URL('../dist/pages/', import.meta.url));
await access(resolve(site, 'index.html')).catch(() => { throw new Error('Run npm run build:site first.'); });
const {chromium} = process.env.PLAYWRIGHT_MODULE
  ? await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href) : await import('playwright');
const origin = 'https://nickvuci.github.io', studio = origin + '/XenStudio/';

// What IntroToXen's studio/xenroll.html does: frame the Studio, then hand it a scale and a task.
const lesson = {tuning: {referenceHz: 220, equave: '2/1', scale: ['1/1', '9/8', '5/4', '4/3', '3/2', '5/3', '15/8', '2/1']}, tempo: 90, bars: 4};
const lessonPage = `<!doctype html><title>Lesson</title><iframe id="roll" style="width:1200px;height:760px;border:0"></iframe><script>
const frame = document.getElementById('roll');
frame.onload = () => {
  window.notes = null;
  window.roll = frame.contentWindow.openXenStudioLesson(${JSON.stringify(JSON.stringify(lesson))},
    {notes: list => { window.notes = list; }, focus() {}, drone() {}, wav() {}});
};
frame.src = '/XenStudio/?xen-lesson=ji-melody';
</script>`;
// Three chords in 12 equal divisions, as the Generalized Tonnetz sends them: [eighths, bass, ...steps].
const tonnetz = [2, 12, '2/1', 220, 120, [[4, 0, 0, 4, 7], [4, 0, 5, 9, 0], [4, 0, 7, 11, 2]]];

const started = Date.now(), errors = [];
const browser = await chromium.launch({channel: process.env.PLAYWRIGHT_CHANNEL || undefined, args: ['--autoplay-policy=no-user-gesture-required']});
try {
  // A visitor with empty storage. `published` is what version.txt says is live, if not this build.
  const visitor = async published => {
    const context = await browser.newContext({viewport: {width: 1280, height: 800}, acceptDownloads: true});
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/lesson.html') return route.fulfill({contentType: 'text/html', body: lessonPage});
      if (published && /^\/XenStudio\/(dev\/)?version\.txt$/.test(url.pathname)) return route.fulfill({contentType: 'text/plain', body: published});
      const file = resolve(site, '.' + url.pathname.replace(/^\/XenStudio(\/dev(?=\/))?/, '').replace(/\/$/, '/index.html'));
      if (!url.pathname.startsWith('/XenStudio/') || !file.startsWith(resolve(site) + sep)) return route.fulfill({status: 404, body: ''});
      const body = await readFile(file).catch(() => null);
      return body ? route.fulfill({contentType: file.endsWith('.html') ? 'text/html' : 'text/plain', body}) : route.fulfill({status: 404, body: ''});
    });
    return async (url, prepare) => {
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on('pageerror', e => errors.push(e.message));
      page.on('dialog', d => d.accept());
      await prepare?.(page);
      await page.goto(url);
      return page;
    };
  };
  const open = await visitor();
  const ready = view => view.locator('#status').filter({hasText: 'Ready.'}).waitFor();
  const count = async (view, n, what) => {
    const events = view.locator('.xenroll-notes [data-event-id]');
    await events.nth(n - 1).waitFor({state: 'attached'});
    assert.equal(await events.count(), n, what);
  };
  const drag = async (page, box, from, to, y) => {
    await page.mouse.move(box.x + box.width * from, box.y + box.height * y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * to, box.y + box.height * y, {steps: 5});
    await page.mouse.up();
  };

  const page = await open(studio);
  await ready(page);
  await drag(page, await page.locator('#canvas').boundingBox(), .3, .45, .5);
  await count(page, 1, 'a drag on the roll draws one note');
  await page.locator('#play').click();
  await page.locator('#playback-status').filter({hasText: 'Playing.'}).waitFor();
  await page.waitForFunction(() => Number.parseFloat(document.querySelector('#position').textContent) > .05);
  await page.locator('#stop').click();
  await page.locator('#file-menu-tab').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save').click()]);
  const file = await download.path(), saved = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(saved.format, 'xen-workstation-project-v1');
  assert.equal(saved.music.events.length, 1, 'the saved project holds the note');
  await page.evaluate(() => document.querySelector('#new-project').click());
  await page.waitForFunction(() => !document.querySelector('.xenroll-notes [data-event-id]'));
  await page.locator('#file').setInputFiles(file);
  await page.locator('#status').filter({hasText: 'Project loaded.'}).waitFor();
  await count(page, 1, 'loading brings the note back');
  await page.close();

  const outer = await open(origin + '/lesson.html'), roll = outer.frameLocator('#roll');
  await roll.locator('.tonal-guide').first().waitFor({state: 'attached'});
  await drag(outer, await roll.locator('#canvas').boundingBox(), .3, .4, .5);
  await outer.waitForFunction(() => window.notes?.length === 1);
  await outer.close();

  const link = await open(studio + '?from=tonnetz-v2#tonnetz=' + encodeURIComponent(JSON.stringify(tonnetz)));
  await count(link, 12, 'three chords of three notes, each with its bass');
  await link.close();

  // The preview of dev is in the same browser storage, and neither may find the other's working copy.
  const both = await visitor(), preview = await both(studio + 'dev/');
  await ready(preview);
  await drag(preview, await preview.locator('#canvas').boundingBox(), .3, .45, .5);
  await count(preview, 1, 'the preview draws too');
  assert.equal(await preview.title(), 'XenStudio dev');
  await preview.waitForTimeout(900);   // it keeps a working copy 400 ms after a change
  const copies = view => view.evaluate(async () => (await indexedDB.databases()).map(d => d.name).filter(n => n.includes('recovery')).sort());
  assert.deepEqual(await copies(preview), ['xen-dev-xen-workstation-recovery']);
  const live = await both(studio);
  await ready(live);
  await live.waitForTimeout(300);
  assert.equal(await live.locator('#restore-recovery').getAttribute('hidden'), '', 'the live app has nothing to restore');
  const again = await both(studio + 'dev/');
  await again.locator('#restore-recovery:not([hidden])').waitFor({state: 'attached'});
  for (const view of [preview, live, again]) await view.close();

  // The page knows its commit. An idle Studio with nothing to lose moves to a newer one by itself.
  const build = (await readFile(resolve(site, 'version.txt'), 'utf8')).trim();
  if (/^[0-9a-f]{40}$/.test(build)) {
    const newer = 'f'.repeat(40);
    for (const place of ['', 'dev/']) {
      const idle = await (await visitor(newer))(studio + place, page => page.clock.install());
      await ready(idle);
      assert.equal(await idle.locator('#deployment-version').textContent(), build.slice(0, 7));
      await idle.clock.runFor(11000);
      await idle.waitForURL('**/XenStudio/' + place + '?xen-build=' + newer);
      await idle.close();
    }
  } else console.log('Update check skipped: this build has uncommitted changes.');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('PASS XenStudio smoke check in ' + ((Date.now() - started) / 1000).toFixed(1) + ' s');
} finally { await browser.close(); }
