import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as m from '../../../packages/xen-math/index.mjs';
import * as music from '../../../packages/xen-music/index.mjs';
import * as rhythm from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument,encodePitchDocument} from '../pitch-document.mjs';
import {proposeTonalContext} from '../tonal-reference.mjs';
import {reveal,editCommand,muteDrawing} from './reveal-helper.mjs';
const cents=f=>1200*Math.log2(f),near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' != '+b);
export async function verifyIdentityHost(browser,url){
 const page=await browser.newPage({viewport:{width:1100,height:850},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id),menu=async id=>{await reveal(page,id);if(id!=='selection-menu'&&await q(id).evaluate(el=>!!el.closest('#selection-menu'))&&!await q('selection-menu').evaluate(el=>el.open))await menu('selection-menu');if(!await q(id).evaluate(e=>e.open))await q(id).locator(':scope > summary').click();};
 async function save(){const editing=await q('selection-menu').evaluate(m=>m.open);const d=page.waitForEvent('download');await q('save').click();if(editing)await menu('selection-menu');return JSON.parse(await readFile(await (await d).path(),'utf8'));}
 async function select(id){if(await q('selection-menu').evaluate(el=>el.open))await q('selection-menu').locator(':scope > summary').click();await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();await q('canvas').scrollIntoViewIfNeeded();const hit=await page.locator('[data-event-id="'+id+'"]').evaluate(el=>{const p=el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM());return {x:p.x,y:p.y};});await page.mouse.click(hit.x,hit.y);await menu('selection-menu');}
 async function degree(ref,member){await q('identity-target-kind').selectOption('degree');await q('identity-target-reference').selectOption(ref);await q('identity-target-member').selectOption(member);}
 async function preview(){await q('identity-preview-bind').click();await q('identity-preview').waitFor();}
 async function apply(){await q('identity-apply').click();await q('identity-preview').waitFor({state:'hidden'});}
 async function choice(event,action){await page.locator('[data-dependency-action="'+event+'"]').selectOption(action);}
 async function depPreview(){await q('tonal-dependency-preview').click();await q('tonal-preview').waitFor();}
 try{
  let context=proposeTonalContext(null,{kind:'create',spec:{kind:'ratios',referenceId:'ji',rootId:'R',newRoot:true,rootHz:240,period:'2/1',members:'a 1/1\nb 5/4\nc 10/8'}}).context;
  context=proposeTonalContext(context,{kind:'create',spec:{kind:'duplicate',referenceId:'other',rootId:'S',newRoot:true,rootHz:240,source:'ji'}}).context;
  const tempoMap=rhythm.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:4,bpm:120,interpolation:'step'}]});
  const beat=music.createBeatEvent({anchor:'beats',id:'glide',startBeat:'1/3',durationBeats:'2/1',amplitude:.2,pitchCurve:[{offsetBeats:'0/1',pitch:cents(220)},{offsetBeats:'2/3',pitch:cents(275)},{offsetBeats:'3/2',pitch:cents(330)}]});
  const free=music.createSecondsEvent({id:'free',start:2,duration:1,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:cents(360)},{offsetSeconds:.5,pitch:cents(380)}]});
  const initial=JSON.parse(encodePitchDocument(createPitchDocument({project:music.createPitchContourProject({context,tempoMap,events:[beat,free]}),rhythm:rhythm.createReferenceCollection([{id:'main',grid:rhythm.createReferenceGrid({period:2,levels:[{id:'pulse',role:'pulse',steps:['1/3','2/3','1/3','2/3']}]})}])})));
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();await muteDrawing(page);
  await q('file').setInputFiles({name:'identity.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(initial))});await q('status').filter({hasText:'Project loaded.'}).waitFor();
  await select('glide');await q('identity-panel').waitFor();assert.match(await q('identity-summary').textContent(),/Absolute/);
  await menu('identity-controls');await degree('ji','c');await q('identity-knot').selectOption('1');
  assert.equal(await q('identity-knot').locator('option').count(),3);
  await preview();assert.equal(await page.locator('[data-identity-ghost=glide]').count(),1);assert.deepEqual(await save(),initial);
  await q('identity-cancel').click();assert.equal(await page.locator('[data-identity-ghost]').count(),0);
  // A session-only snap-source change invalidates a prepared identity action.
  await preview();await menu('tonal-panel');await q('tonal-snap-source').selectOption('tonal');await q('identity-preview').waitFor({state:'hidden'});assert.equal(await page.locator('[data-identity-ghost]').count(),0);assert.deepEqual(await save(),initial);
  await q('tonal-snap-source').selectOption('off');await menu('identity-controls');await preview();await apply();const bound=await save();
  const a=bound.music.events[0];assert.equal(a.pitch.anchor.memberId,'c');assert.equal(a.pitch.knotIndex,1);assert.equal(a.pitch.knots[1].cents,0);
  near(a.pitch.displacementCents,cents(275/300));assert.deepEqual(a.time,initial.music.events[0].time);assert.deepEqual(bound.rhythm,initial.rhythm);
  assert.equal(await page.locator('[data-event-id=glide]').getAttribute('data-pitch-identity'),'degree');
  await degree('ji','b');await preview();await apply();const alias=await save();assert.equal(alias.music.events[0].pitch.anchor.memberId,'b');
  await degree('other','c');await q('identity-mode').selectOption('follow');await preview();await apply();const independent=await save();assert.equal(independent.music.events[0].pitch.anchor.referenceId,'other');
  await select('free');await menu('identity-controls');await q('identity-target-kind').selectOption('interval');await q('identity-target-root').selectOption('R');await q('identity-target-interval').fill('3/2');await q('identity-knot').selectOption('1');await q('identity-mode').selectOption('align');
  await preview();const ghost=await page.locator('[data-identity-ghost=free]').getAttribute('d');await apply();assert.equal(await page.locator('[data-event-id=free]').getAttribute('d'),ghost);
  const mixed=await save();assert.equal(mixed.music.events[1].pitch.anchor.kind,'interval');assert.equal(mixed.music.events[1].pitch.displacementCents,0);assert.equal(mixed.music.events[1].pitch.knotIndex,1);
  // Change shared root R: interval event follows, independent degree stays.
  await menu('tonal-panel');await menu('tonal-roots');await page.locator('[data-tonal-root-hz=R]').fill('260');await page.locator('[data-tonal-root-preview=R]').click();
  await q('tonal-dependencies').waitFor();await q('tonal-dependency-preview').click();assert.match(await q('tonal-error').textContent(),/every affected/);
  await choice('free','retain-follow');await depPreview();await q('tonal-commit').click();const retuned=await save();assert.deepEqual(retuned.music,mixed.music);assert.equal(retuned.pitchContext.roots.find(r=>r.id==='R').hz,260);
  // Replace other reference with continuity; alias members separate.
  await menu('tonal-create');await q('tonal-operation').selectOption('replace');await q('tonal-continuity').check();await q('tonal-reference-id').fill('other');await q('tonal-kind').selectOption('ratios');await q('tonal-root-choice').selectOption('S');await q('tonal-period').fill('2/1');await q('tonal-members').fill('a 1/1\nb 5/4\nc 4/3');
  await q('tonal-preview-create').click();await q('tonal-dependencies').waitFor();await choice('glide','retain-preserve');await depPreview();await q('tonal-commit').click();const split=await save();
  assert.equal(split.music.events[0].pitch.anchor.memberId,'c');near(split.music.events[0].pitch.displacementCents,independent.music.events[0].pitch.displacementCents+cents(300/320));
  await page.locator('[data-tonal-remove=other]').click();await q('tonal-dependencies').waitFor();
  await choice('glide','reassign-preserve');await q('dependency-0-kind').selectOption('degree');await q('dependency-0-reference').selectOption('ji');await q('dependency-0-member').selectOption('b');await depPreview();
  await q('tonal-commit').click();const removed=await save();assert.equal(removed.pitchContext.references.length,1);assert.equal(removed.music.events[0].pitch.anchor.referenceId,'ji');
  await q('undo').click();assert.deepEqual(await save(),split);await q('redo').click();assert.deepEqual(await save(),removed);
  // Multi-detach uses one revision and never converts native time coordinates.
  await editCommand(page,'select-all');await menu('identity-controls');await q('identity-preview-detach').click();await q('identity-preview').waitFor();await apply();
  const detached=await save();assert.ok(detached.music.events.every(e=>e.pitch.kind==='absolute'));assert.deepEqual(detached.music.events.map(e=>e.time),initial.music.events.map(e=>e.time));
  await q('undo').click();assert.deepEqual(await save(),removed);
  await page.locator('#recovery-status[data-state=saved]').waitFor();await page.reload();await q('status').filter({hasText:'Ready.'}).waitFor();await page.locator('#recovery-status[data-state=restore]').waitFor();
  await menu('recovery-menu');await q('restore-recovery').click();await q('status').filter({hasText:'Working copy restored.'}).waitFor();assert.deepEqual(await save(),removed);
  await page.setViewportSize({width:390,height:844});await select('glide');await menu('identity-controls');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);console.log('B03.6e identity host passed: middle native knot, preserve/align, alias reassignment, independent roots, explicit dependency choices, continuity, removal, group detach, undo and recovery');
 }finally{await page.close();}
}
