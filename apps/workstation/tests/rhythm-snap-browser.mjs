// B.07.6 snap audit through the real canvas (R-031): draw and move with
// time snap and pitch snap in all four combinations. The axis that is not
// snapped keeps exactly the both-off value; the snapped axis lands on a
// rhythm guide (time) or a drawn tonal guide (pitch).
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {openRhythmRail} from './rhythm-rail-helpers.mjs';
const COMBOS=[[false,false],[true,false],[false,true],[true,true]];
export async function verifyRhythmSnap(browser,url){
 const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id);
 async function save(){const d=page.waitForEvent('download');await q('save').click();return JSON.parse(await readFile(await (await d).path(),'utf8'));}
 async function set(time,pitch){
  await q('rhythm-snap').setChecked(time);
  const lock=page.locator('#pitch-list [data-action=snap]').first();
  if(await lock.getAttribute('aria-pressed')!==String(pitch))await lock.click();
 }
 const read=doc=>doc.music.events.map(e=>({id:e.id,start:e.time.start,duration:e.time.duration,pitch:e.pitch.knots.map(k=>k.pitch)}));
 const tonal=()=>page.locator('[data-tonal-pitch]').evaluateAll(l=>l.map(n=>Number(n.getAttribute('data-tonal-pitch'))));
 try{
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
  await openRhythmRail(page);
  await q('rhythm-bpm').fill('60');await q('rhythm-metre').selectOption('4/4');
  await q('canvas').focus();await page.keyboard.press('t');
  await q('rail-root-note').selectOption({label:'C'});await q('rail-root-octave').fill('4');await q('rail-root-octave').dispatchEvent('change');
  await page.locator('#rail-family [data-value=equal]').click();await page.locator('#rail-edo-chips [data-divisions="12"]').click();
  await q('canvas').focus();await page.keyboard.press('t');
  await q('view-start').fill('0');await q('view-end').fill('8');await q('view-end').press('Enter');
  await page.locator('[data-rhythm-section="editing"]').click();
  assert.match(await q('rhythm-snap-state').textContent(),/^Time snaps to main .* · pitch snaps to \d+ tonal targets\.$/);
  await set(false,false);assert.equal(await q('rhythm-snap-state').textContent(),'Time snap off · pitch snap off.');
  const guides=await tonal();assert.ok(guides.length>=6,'12-EDO guides drawn');
  const box=await q('canvas').boundingBox();
  // Points chosen between guides on both axes; checked below against the both-off result.
  const x1=box.x+box.width*.237,x2=box.x+box.width*.411,y=box.y+box.height*.533;
  // ---- Draw --------------------------------------------------------------
  const drawn={};
  await page.locator('#draw-tool').click();await page.locator('[data-tool=note]').click();
  for(const [time,pitch] of COMBOS){
   await set(time,pitch);
   await page.mouse.move(x1,y);await page.mouse.down();await page.mouse.move(x2,y,{steps:4});await page.mouse.up();
   const doc=await save();assert.equal(doc.music.events.length,1);drawn[time+'/'+pitch]=read(doc)[0];
   await q('undo').click();assert.equal((await save()).music.events.length,0);
  }
  const d=(t,p)=>drawn[t+'/'+p];
  assert.ok(!Number.isInteger(d(false,false).start)&&!guides.includes(d(false,false).pitch[0]),'raw point is off both grids');
  // Cell snapping: the note fills the 1 s cells the drag covered.
  assert.equal(d(true,false).start,Math.floor(d(false,false).start),'onset is the guide at or before the pointer');
  assert.equal(d(true,false).start+d(true,false).duration,Math.ceil(d(false,false).start+d(false,false).duration),'end is the guide after the pointer');
  assert.ok(guides.includes(d(false,true).pitch[0]),'pitch lands on a drawn tonal guide');
  assert.deepEqual(d(true,false).pitch,d(false,false).pitch,'time snap leaves pitch exact');
  assert.equal(d(false,true).start,d(false,false).start,'pitch snap leaves time exact');assert.equal(d(false,true).duration,d(false,false).duration);
  assert.equal(d(true,true).start,d(true,false).start);assert.equal(d(true,true).duration,d(true,false).duration);assert.deepEqual(d(true,true).pitch,d(false,true).pitch);
  // ---- Click: right of a cell's middle still fills that cell ---------------
  await set(true,false);
  // Map time to client x from two drawn guides (the plot area, not the whole SVG).
  const marks=await page.locator('.rhythm-guide').evaluateAll(ls=>ls.map(l=>{const p=l.ownerSVGElement.createSVGPoint();p.x=+l.getAttribute('x1');p.y=+l.getAttribute('y1');return {beat:l.dataset.beat,x:p.matrixTransform(l.getScreenCTM()).x};}));
  const g2=marks.find(m=>m.beat==='2/1').x,g3=marks.find(m=>m.beat==='3/1').x,at=t=>g2+(g3-g2)*(t-2);
  for(const [t,start] of [[2.8,2],[2.2,2],[2.5,2]]){
   await page.mouse.move(at(t),y);
   assert.deepEqual(await page.locator('.snap-cell').evaluate(r=>[Number(r.dataset.start),Number(r.dataset.end)]),[start,start+1],'hover shows the cell under the pointer');
   await page.mouse.down();await page.mouse.up();
   const e=read(await save())[0];assert.equal(e.start,start,'click at '+t+' s fills the cell it is in');assert.equal(e.start+e.duration,start+1);
   await q('undo').click();
  }
  // Dragging left from inside a cell keeps that cell and extends back to the pointer's cell.
  await page.mouse.move(at(3.6),y);await page.mouse.down();await page.mouse.move(at(1.3),y,{steps:4});await page.mouse.up();
  {const e=read(await save())[0];assert.equal(e.start,1);assert.equal(e.start+e.duration,4);}
  await q('undo').click();
  // ---- Move --------------------------------------------------------------
  await set(false,false);
  await page.mouse.move(x1,y);await page.mouse.down();await page.mouse.move(x2,y,{steps:4});await page.mouse.up();
  const original=read(await save())[0];
  await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();
  const moved={};
  for(const [time,pitch] of COMBOS){
   await set(time,pitch);
   const hit=await page.locator('[data-hit-id="'+original.id+'"]').boundingBox(),sx=hit.x+hit.width/2,sy=hit.y+hit.height/2;
   await page.mouse.move(sx,sy);await page.mouse.down();await page.mouse.move(sx+box.width*.093,sy-box.height*.061,{steps:5});await page.mouse.up();
   const after=read(await save())[0];moved[time+'/'+pitch]=after;
   assert.match(await q('undo').getAttribute('aria-label'),/^Undo: Move/);
   await q('undo').click();assert.deepEqual(read(await save())[0],original);
  }
  const m=(t,p)=>moved[t+'/'+p];
  assert.notEqual(m(false,false).start,original.start);assert.notEqual(m(false,false).pitch[0],original.pitch[0]);
  assert.ok(Number.isInteger(m(true,false).start),'moved onset on a pulse');assert.equal(m(true,false).duration,original.duration,'length kept');
  assert.ok(guides.includes(m(false,true).pitch[0]),'moved pitch on a guide');
  assert.deepEqual(m(true,false).pitch,m(false,false).pitch,'time snap leaves pitch exact');
  assert.equal(m(false,true).start,m(false,false).start,'pitch snap leaves time exact');
  assert.equal(m(true,true).start,m(true,false).start);assert.deepEqual(m(true,true).pitch,m(false,true).pitch);
  assert.deepEqual(errors,[]);
  console.log('Rhythm snap audit passed: draw and move in four time/pitch snap combinations, unaffected axis exact, snap state line');
 }finally{await page.close();}
}
