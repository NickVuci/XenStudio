// Guides panel: a blank piano roll by default, grid lines on request, and
// colour, opacity, line style and visibility for each rhythm lane (from its
// swatch in the Rhythm rail, B.07.7d) and each tuning, several drawn together. Styles are saved with the project and
// undoable; hiding a guide never changes snapping or music.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {openRhythmRail} from './rhythm-rail-helpers.mjs';
export async function verifyGuides(browser,url){
 const page=await browser.newPage({viewport:{width:1400,height:950},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id),row=(k,id)=>page.locator('.guide-row[data-guide-kind="'+k+'"][data-guide-id="'+id+'"]');
 const field=(k,id,f)=>row(k,id).locator('[data-guide-field="'+f+'"]');
 async function save(){const d=page.waitForEvent('download');await q('save').click();return JSON.parse(await readFile(await (await d).path(),'utf8'));}
 async function load(doc){await q('file').setInputFiles({name:'g.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});await q('status').filter({hasText:'Project loaded.'}).waitFor();}
 const setColor=(loc,v)=>loc.evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));},v);
 const setRange=(loc,v)=>loc.evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));},String(v));
 const strokes=sel=>page.locator(sel).evaluateAll(l=>l.map(x=>({stroke:getComputedStyle(x).stroke,opacity:getComputedStyle(x).strokeOpacity,dash:getComputedStyle(x).strokeDasharray})));
 try{
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
  // The grid-lines switch sits in the Rhythm bar.
  await openRhythmRail(page);
  // Blank by default: no background lines, axis numbers kept.
  assert.equal(await page.locator('.grid-line').count(),0);assert.ok(await page.locator('[data-axis-tick="time"]').count()>0);
  assert.equal(await q('guides-grid').isChecked(),false);
  const base=await save();assert.equal(base.guides,undefined,'defaults write no guides key');
  await q('guides-grid').check();
  assert.ok(await page.locator('.grid-line').count()>0);assert.equal(await q('undo').getAttribute('aria-label'),'Undo: Show grid lines');
  assert.deepEqual((await save()).guides,{grid:true});
  await q('undo').click();assert.equal(await page.locator('.grid-line').count(),0);assert.equal(await q('guides-grid').isChecked(),false);
  assert.equal((await save()).guides,undefined);
  // Several rhythm grids, each in its own colour by default.
  await openRhythmRail(page);await q('rhythm-bpm').fill('60');await q('rhythm-metre').selectOption('4/4');
  await q('rhythm-poly-ratio').fill('3:2');await q('rhythm-poly-add').click();
  // B.07.7d: rhythm lanes are styled from their swatch in the Rhythm rail.
  assert.equal(await page.locator('.rhythm-lane').count(),3);
  await page.locator('.rhythm-lane[data-grid="main"] .rhythm-lane-swatch').click();
  const [main0]=await strokes('.rhythm-guide[data-grid-ids="main"]'),[poly0]=await strokes('.rhythm-guide[data-grid-ids="poly3"]');
  assert.notEqual(main0.stroke,poly0.stroke,'a second grid gets a distinct default colour');
  // Colour, opacity and line style of one grid.
  await setColor(field('rhythm','main','color'),'#c0392b');
  assert.equal(await q('undo').getAttribute('aria-label'),'Undo: Colour of grid main');
  for(const s of await strokes('.rhythm-guide[data-grid-ids~="main"]'))assert.equal(s.stroke,'rgb(192, 57, 43)');
  await setRange(field('rhythm','main','opacity'),50);
  const cycle=(await strokes('.rhythm-guide.role-cycle[data-grid-ids~="main"]'))[0];assert.equal(Number(cycle.opacity),.5,'cycle at the chosen opacity');
  const pulse=(await strokes('.rhythm-guide.role-pulse[data-grid-ids~="main"]'))[0];assert.ok(Number(pulse.opacity)<.5,'finer levels stay lighter');
  await field('rhythm','main','line').selectOption('dotted');
  for(const s of await strokes('.rhythm-guide[data-grid-ids~="main"]'))assert.equal(s.dash,'1.5px, 3px');
  assert.deepEqual((await save()).guides.rhythm,{main:{color:'#c0392b',line:'dotted',opacity:.5}});
  // Hiding a grid stops drawing it, but snapping is unchanged.
  await page.locator('#draw-tool').click();await page.locator('[data-tool=note]').click();
  const box=await q('canvas').boundingBox(),y=box.y+box.height*.5,x1=box.x+box.width*.35,x2=box.x+box.width*.45;
  const drawAt=async()=>{await page.mouse.move(x1,y);await page.mouse.down();await page.mouse.move(x2,y,{steps:3});await page.mouse.up();const e=(await save()).music.events[0];await q('undo').click();return e.time;};
  const shown=await drawAt();
  await page.locator('[data-lane-toggle=show][data-grid=main]').click();
  assert.equal(await page.locator('.rhythm-guide[data-grid-ids~="main"]').count(),0);assert.ok(await page.locator('.rhythm-guide[data-grid-ids~="poly3"]').count()>0);
  assert.deepEqual(await drawAt(),shown,'snap targets do not depend on drawing');
  await page.locator('[data-lane-toggle=show][data-grid=main]').click();
  assert.ok(await page.locator('.rhythm-guide[data-grid-ids~="main"]').count()>0);
  // Reset clears the style back to the defaults.
  await row('rhythm','main').getByRole('button',{name:'Reset style of grid main'}).click();
  assert.equal((await save()).guides?.rhythm?.main,undefined);
  // Several tunings together: the panel's 12-EDO plus an added 19-EDO.
  await q('canvas').focus();await page.keyboard.press('t');
  await q('rail-root-note').selectOption({label:'C'});await q('rail-root-octave').fill('4');await q('rail-root-octave').dispatchEvent('change');
  await page.locator('#rail-family [data-value=equal]').click();await page.locator('#rail-edo-chips [data-divisions="12"]').click();
  // Tunings and their colours are in the Tuning rail, which stays open.
  const beforeTuning=await save();
  await q('rail-extra-value').fill('19');await page.locator('#rail-extra-add button[type=submit]').click();
  assert.equal(await q('undo').getAttribute('aria-label'),'Undo: Add tuning edo19');
  assert.ok(await page.locator('.tonal-guide[data-tonal-key="edo19"]').count()>0);assert.ok(await page.locator('.tonal-guide[data-tonal-key="tuning"]').count()>0);
  const [t12]=await strokes('.tonal-guide[data-tonal-key="tuning"]:not(.root-guide)'),[t19]=await strokes('.tonal-guide[data-tonal-key="edo19"]:not(.root-guide)');
  assert.notEqual(t12.stroke,t19.stroke,'a second tuning gets a distinct default colour');
  const withTunings=await save();assert.deepEqual(withTunings.music,beforeTuning.music,'adding a tuning guide never changes music');assert.deepEqual(withTunings.rhythm,beforeTuning.rhythm);
  await field('tonal','edo19','line').selectOption('dashed');
  for(const s of await strokes('.tonal-guide[data-tonal-key="edo19"]:not(.root-guide)'))assert.equal(s.dash,'6px, 4px');
  await row('tonal','tuning').locator('input[type=checkbox]').uncheck();
  assert.equal(await page.locator('.tonal-guide[data-tonal-key="tuning"]').count(),0);
  // Save and reopen keeps every choice and redraws it.
  const styled=await save();
  assert.deepEqual(styled.guides.tonal,{edo19:{line:'dashed'},tuning:{hidden:true}});
  await load(base);assert.equal(await page.locator('.guide-row[data-guide-kind="tonal"]').count(),0);
  await load(styled);
  assert.equal(await row('tonal','tuning').locator('input[type=checkbox]').isChecked(),false);assert.equal(await field('tonal','edo19','line').inputValue(),'dashed');
  assert.equal(await page.locator('.tonal-guide[data-tonal-key="tuning"]').count(),0);
  // Removing an extra tuning is one undoable edit.
  await row('tonal','edo19').getByRole('button',{name:'Remove tuning edo19'}).click();
  assert.equal(await q('undo').getAttribute('aria-label'),'Undo: Remove tuning guide edo19');assert.equal(await row('tonal','edo19').count(),0);
  await q('undo').click();assert.equal(await row('tonal','edo19').count(),1);
  // PR #24 review: undoing a Remove, and undo then redo of an Add, draw the tuning again.
  assert.ok(await page.locator('.tonal-guide[data-tonal-key="edo19"]').count()>0,'undone Remove is drawn');
  await q('rail-extra-value').fill('5');await page.locator('#rail-extra-add button[type=submit]').click();
  assert.ok(await page.locator('.tonal-guide[data-tonal-key="edo5"]').count()>0);
  await q('undo').click();assert.equal(await page.locator('.tonal-guide[data-tonal-key="edo5"]').count(),0);
  await q('redo').click();assert.ok(await page.locator('.tonal-guide[data-tonal-key="edo5"]').count()>0,'redone Add is drawn');
  assert.equal(await row('tonal','edo5').getByLabel('Show tuning edo5').isChecked(),true);
  assert.deepEqual(errors,[]);
  console.log('Guides passed: blank by default, grid lines, several grids and tunings with distinct colours, colour/opacity/line, hide without changing snap, reset, add/remove tuning, save/reload, undo');
 }finally{await page.close();}
}
