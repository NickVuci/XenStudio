import {editCommand} from './reveal-helper.mjs';
// Tracks: several tracks, each with its own tuning, rhythm lane and
// instrument default; drawing on the active track, undo, fading and save/load.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
export async function verifyTracks(browser,url){
 const page=await browser.newPage({viewport:{width:1400,height:950},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id);
 async function save(){const d=page.waitForEvent('download');await q('save').click();return JSON.parse(await readFile(await (await d).path(),'utf8'));}
 async function load(doc){await q('file').setInputFiles({name:'t.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});await q('status').filter({hasText:'Project loaded.'}).waitFor();}
 const menu=async open=>{
  if(await q('track-settings').isVisible()===open)return;
  if(open)await page.locator('.track-channel:has([aria-pressed=true].track-number) .track-title').click();
  else await page.getByLabel('Close track settings').click();
 };
 try{
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
  assert.equal(await q('tracks-active').textContent(),'Track 1');
  assert.equal((await save()).tracks,undefined,'a project without tracks writes none');
  // Two tunings: 12-EDO in the rail and an added 22-EDO.
  await q('canvas').focus();await page.keyboard.press('t');
  await page.locator('#rail-family [data-value=equal]').click();await page.locator('#rail-edo-chips [data-divisions="12"]').click();
  await q('rail-extra-value').fill('22');await page.locator('#rail-extra-add button[type=submit]').click();
  await q('tuning-rail-close').click();
  // Track 2 uses 22-EDO.
  await menu(true);await q('tracks-add').click();
  assert.equal(await q('tracks-active').textContent(),'Track 2');
  const row=page.locator('.track-row[data-track-id=t2]');
  await row.getByLabel('Tuning of Track 2').selectOption('edo22');
  await row.getByLabel('Name of Track 2').fill('Bass');await row.getByLabel('Name of Track 2').press('Enter');
  assert.equal(await q('tracks-active').textContent(),'Bass');
  assert.ok(await page.locator('.tonal-guide[data-tonal-key=edo22]').count()>0);
  assert.equal(await page.locator('.tonal-guide[data-tonal-key=tuning]').count(),0,'only the active track\'s tuning is drawn');
  await menu(false);
  await page.getByLabel('Switch to Track 1', {exact:true}).click();
  await page.getByLabel('Mute Bass', {exact:true}).click();
  await page.getByLabel('Volume of Bass').fill('35');
  assert.equal(await q('tracks-active').textContent(),'Track 1');
  await page.getByLabel('Switch to Bass').click();
  assert.equal(await page.getByLabel('Mute Bass', {exact:true}).getAttribute('aria-pressed'),'true');
  await page.getByLabel('Mute Bass', {exact:true}).click();
  assert.equal(await page.getByLabel('Volume of Bass').inputValue(),'35');
  // A note drawn now is on Bass, in one undo step.
  await page.locator('#draw-tool').click();await page.locator('[data-tool=note]').click();
  const box=await q('canvas').boundingBox(),y=box.y+box.height*.5;
  await page.mouse.move(box.x+box.width*.3,y);await page.mouse.down();await page.mouse.move(box.x+box.width*.4,y,{steps:3});await page.mouse.up();
  const drawn=await save(),id=drawn.music.events[0].id;
  assert.deepEqual(drawn.tracks.find(t=>t.id==='t2'),{id:'t2',name:'Bass',tuning:'edo22',events:[id]});
  await q('undo').click();
  assert.equal((await save()).tracks.find(t=>t.id==='t2').events,undefined,'undo removes the note and its membership together');
  await q('redo').click();
  // Back on Track 1, Bass's note is faded and its 12-EDO tuning returns when chosen.
  await menu(true);await page.locator('.track-row[data-track-id=t1]').getByLabel('Tuning of Track 1').selectOption('tuning');
  await page.locator('.track-row[data-track-id=t1] input[type=radio]').check();
  assert.equal(await q('tracks-active').textContent(),'Track 1');
  assert.equal(await page.locator('.event.other-track').count(),1);
  const colour=(sel,property)=>page.locator(sel).evaluate((e,p)=>getComputedStyle(e)[p],property);
  const bass=await colour('.event.other-track','stroke');
  assert.equal(bass,await colour('.track-channel:nth-child(2) .track-number','color'),'a note has the colour of its track');
  assert.notEqual(bass,await colour('.track-channel:nth-child(1) .track-number','backgroundColor'),'each track has its own colour');
  assert.ok(await page.locator('.tonal-guide[data-tonal-key=tuning]').count()>0);
  // Undo and redo of the active track's tuning also restore what is drawn and snapped to.
  await page.locator('.track-row[data-track-id=t1]').getByLabel('Tuning of Track 1').selectOption('edo22');
  assert.equal(await page.locator('.tonal-guide[data-tonal-key=tuning]').count(),0);
  await menu(false);await q('undo').click();
  await page.locator('.tonal-guide[data-tonal-key=tuning]').first().waitFor({state:'attached'});
  assert.equal(await page.locator('.tonal-guide[data-tonal-key=edo22]').count(),0,'undo restores the active track\'s tuning');
  await q('redo').click();await page.locator('.tonal-guide[data-tonal-key=edo22]').first().waitFor({state:'attached'});
  assert.equal(await page.locator('.tonal-guide[data-tonal-key=tuning]').count(),0,'redo reapplies it');
  await q('undo').click();await page.locator('.tonal-guide[data-tonal-key=tuning]').first().waitFor({state:'attached'});
  // Clicking or dragging Bass's faded note from Track 1 neither selects nor moves it.
  await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();
  const before=(await save()).music.events[0];
  await page.mouse.move(box.x+box.width*.35,y);await page.mouse.down();await page.mouse.move(box.x+box.width*.45,y+20,{steps:3});await page.mouse.up();
  assert.equal(await page.locator('.event.selected').count(),0,'another track\'s note cannot be picked');
  assert.deepEqual((await save()).music.events[0],before,'another track\'s note cannot be dragged');
  const faded=await page.locator('.event.other-track').evaluate(el=>{
   const point=el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM());
   return {x:point.x,y:point.y};
  });
  await page.mouse.click(faded.x,faded.y,{button:'right'});
  assert.deepEqual((await save()).music.events[0],before,'quick erase leaves other tracks intact');
  await menu(true);
  // Moving the note to Track 1, then save and reload.
  await menu(false);await editCommand(page,'select-all');
  await menu(true);await q('tracks-move').click();
  assert.equal(await page.locator('.event.other-track').count(),0);
  const saved=await save();
  assert.deepEqual(saved.tracks,[{id:'t1',name:'Track 1',tuning:'tuning'},{id:'t2',name:'Bass',tuning:'edo22'}]);
  await load({...saved,tracks:undefined});assert.equal(await page.locator('.track-row').count(),1);
  await load(saved);
  assert.equal(await page.getByLabel('Volume of Bass').inputValue(),'100');
  assert.equal(await page.locator('.track-row').count(),2);
  await menu(true);
  await page.locator('.track-row[data-track-id=t2]').getByRole('button',{name:'Remove Bass'}).click();
  assert.equal(await page.locator('.track-row').count(),1);
  assert.equal(await page.locator('[data-voice]').count(),0,'one track alone keeps the plain colour');
  await menu(false);
  await page.keyboard.press('Control+a');
  await q('copy-notes').click();
  await q('duplicate-notes').click();
  assert.equal((await save()).music.events.length,2);
  await q('undo').click();
  await q('quick-track').click();
  await q('paste-notes').click();
  const pasted=await save();
  assert.equal(pasted.music.events.length,2);
  assert.equal(pasted.tracks[1].events.length,1);
  await q('undo').click();
  assert.equal((await save()).music.events.length,1);
  assert.deepEqual(errors,[]);
  console.log('Tracks passed: add, rename, per-track tuning, drawing on the active track in one undo step, fading, move, save/load, remove');
 }finally{await page.close();}
}
