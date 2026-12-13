// Actual host browser regression: v5 fixture through existing visible controls.
import assert from 'node:assert/strict';
import {openRhythmRail} from './rhythm-rail-helpers.mjs';
import {readFile} from 'node:fs/promises';
import * as m from '../../../packages/xen-math/index.mjs';
import * as music from '../../../packages/xen-music/index.mjs';
import * as r from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument,encodePitchDocument} from '../pitch-document.mjs';
const ratio=(n,d=1n)=>m.normalizeIntervalValue(m.makeRationalExpr(m.BigRational.from(n,d)));
export async function verifyNativeCanvas(browser,url){
 const page=await browser.newPage({viewport:{width:1100,height:850},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 try{
  const hz=240,t=m.createTuningReference({id:'t',rootHz:hz,period:ratio(2n),members:[{id:'a',interval:ratio(4n,3n)},{id:'b',interval:ratio(4n,3n)}]});
  const context=m.createPitchIdentityContext([{id:'r',hz}],m.createPitchReferenceCollection([m.createTuningPitchReference('ref',t)]),[{referenceId:'ref',rootId:'r'}]);
  const tempoMap=r.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:4,bpm:120,interpolation:'step'}]});
  const event=music.reconstructPitchContour({anchor:'beats',id:'bound',startBeat:'0/1',durationBeats:'2/1',amplitude:.2,pitchAnchor:m.degreePitchIdentity({referenceId:'ref',memberId:'b',periodIndex:0n}),knotIndex:1,displacementCents:12.5,offsets:[{offsetBeats:'0/1',cents:-300},{offsetBeats:'1/1',cents:0},{offsetBeats:'3/2',cents:150}]},context);
  const grid=r.createReferenceGrid({period:2,levels:[{id:'pulse',role:'pulse',steps:['1/3','2/3','1/3','2/3']}]});
  const initial=JSON.parse(encodePitchDocument(createPitchDocument({project:music.createPitchContourProject({context,tempoMap,events:[event]}),rhythm:r.createReferenceCollection([{id:'main',grid}])})));
  const q=id=>page.locator('#'+id),path=()=>page.locator('[data-event-id="bound"]');
  async function save(){const p=page.waitForEvent('download');await q('save').click();return JSON.parse(await readFile(await (await p).path(),'utf8'));}
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
  await q('file').setInputFiles({name:'native-v5.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(initial))});
  await q('status').filter({hasText:'Project loaded.'}).waitFor();
  assert.deepEqual(await save(),initial);
  await q('canvas').scrollIntoViewIfNeeded();await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();
  const hit=await path().evaluate(el=>{const p=el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM());return {x:p.x,y:p.y};});
  await page.mouse.click(hit.x,hit.y);
  await q('selection-menu').locator(':scope > summary').click();
  await q('inspector').waitFor();
  await q('selection-menu').locator(':scope > summary').click();
  const grip=await page.locator('[data-resize-id="bound"]').boundingBox(),prior=await path().getAttribute('d');
  await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);await page.mouse.down();await page.mouse.move(grip.x+grip.width/2+30,grip.y+grip.height/2,{steps:8});
  await page.waitForFunction(old=>document.querySelector('[data-event-id="bound"]').getAttribute('d')!==old,prior);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
  const preview=await path().getAttribute('d');await page.mouse.up();assert.equal(await path().getAttribute('d'),preview);
  const resized=await save(),a=resized.music.events[0],old=initial.music.events[0];
  assert.deepEqual(a.pitch.anchor,old.pitch.anchor);assert.equal(a.pitch.knotIndex,1);assert.equal(a.pitch.displacementCents,12.5);
  assert.deepEqual(a.pitch.knots.map(k=>k.cents),old.pitch.knots.map(k=>k.cents));assert.notEqual(a.time.durationBeats,old.time.durationBeats);
  // Native onset shift under nonlinear tempo; the displayed curve changes
  // geometry, but its native pitch offsets and selected anchor do not.
  await q('canvas').scrollIntoViewIfNeeded();
  const moveHit=await path().evaluate(el=>{const p=el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM());return {x:p.x,y:p.y};});
  await page.mouse.move(moveHit.x,moveHit.y);await page.mouse.down();await page.mouse.move(moveHit.x+20,moveHit.y,{steps:8});
  await page.waitForFunction(old=>document.querySelector('[data-event-id="bound"]').getAttribute('d')!==old,preview);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
  const movePreview=await path().getAttribute('d');await page.mouse.up();assert.equal(await path().getAttribute('d'),movePreview);
  const moved=await save();assert.notEqual(moved.music.events[0].time.startBeat,a.time.startBeat);
  assert.equal(moved.music.events[0].time.durationBeats,a.time.durationBeats);assert.deepEqual(moved.music.events[0].pitch,a.pitch);
  await q('selection-menu').locator(':scope > summary').click();
  await q('event-gain').fill('.35');await q('event-gain').press('Enter');
  await q('selection-menu').locator(':scope > summary').click();
  const gain=await save();assert.equal(gain.music.events[0].amplitude,.35);assert.deepEqual(gain.music.events[0].pitch,a.pitch);assert.deepEqual(gain.music.events[0].time,moved.music.events[0].time);
  await q('undo').click();assert.deepEqual(await save(),moved);await q('redo').click();assert.deepEqual(await save(),gain);
  await openRhythmRail(page);await page.locator('[data-rhythm-section=editing]').click();assert.equal(await q('rhythm-seconds').isDisabled(),true);
  await q('rhythm-bpm').fill('90');await q('rhythm-tempo-apply').click();
  // B07-D21: replacing a variable tempo map is confirmed first.
  assert.match(await q('rhythm-confirm-text').textContent(),/Replace the \d+-point tempo map with ♩ = 90\?/);await q('rhythm-confirm-apply').click();
  const retimed=await save();assert.deepEqual(retimed.music.events,gain.music.events);assert.deepEqual(retimed.pitchContext,initial.pitchContext);
  assert.equal(retimed.music.tempoMap.points[0].bpm,'90/1');
  await q('play').click();await q('playback-status').filter({hasText:'Playing.'}).waitFor();await q('stop').click();
  assert.deepEqual(await save(),retimed);
  assert.deepEqual(errors,[]);
  console.log('B03.6b native canvas browser passed: loaded symbolic v5, native resize and move preview parity, gain, single history, tempo, playback and exact save');
 }finally{await page.close();}
}
