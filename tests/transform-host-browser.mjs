import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as m from 'xencore';
import * as music from 'xencore/music';
import * as rhythm from 'xencore/rhythm';
import {createPitchDocument,encodePitchDocument,proposeTonalContext} from 'xencore/project';
import {reveal,editCommand,muteDrawing,openMenu} from './reveal-helper.mjs';
const cents=f=>1200*Math.log2(f),near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' != '+b);
export async function verifyTransformHost(browser,url){
 const page=await browser.newPage({viewport:{width:1100,height:850},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id),menu=async id=>{await reveal(page,id);if(id!=='selection-menu'&&await q(id).evaluate(el=>!!el.closest('#selection-menu'))&&!await q('selection-menu').evaluate(el=>el.open))await menu('selection-menu');if(!await q(id).evaluate(e=>e.open))await q(id).locator(':scope > summary').click();};
 // Saving or clicking the roll dismisses the selection menu.
 async function choice(id,v){await menu('transform-controls');await q('transform-'+id).selectOption(v);}
 const fill=(id,v)=>q('transform-'+id).fill(v);
 async function save(){const p=page.waitForEvent('download');await openMenu(page);await q('save').click();return JSON.parse(await readFile(await (await p).path(),'utf8'));}
 async function preview(){await menu('transform-controls');await q('transform-prepare').click();const error=await q('transform-error').textContent();assert.ok(await q('transform-preview').isVisible(),`Preview failed: ${error}; operation=${await q('transform-kind').inputValue()}; source=${await q('transform-source-state').textContent()}; event=${await q('transform-event').inputValue()}; knot=${await q('transform-knot').inputValue()}`);}
 // Escape closes the whole selection menu, preview included. Ask the page itself: in WebKit, Playwright
 // looks only at the innermost disclosure and still calls the preview visible.
 const gone=id=>page.waitForFunction(id=>!document.getElementById(id).checkVisibility(),id);
 async function apply(){await q('transform-apply').click();await q('transform-preview').waitFor({state:'hidden'});}
 try{
  const c=proposeTonalContext(null,{kind:'create',spec:{kind:'ratios',referenceId:'ji',rootId:'R',newRoot:true,rootHz:240,period:'2/1',members:'a 1/1\nb 5/4\nc 10/8'}}).context;
  const tempoMap=rhythm.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:4,bpm:120,interpolation:'step'}]});
  const glide=music.reconstructPitchContour({anchor:'beats',id:'glide',startBeat:'1/3',durationBeats:'2/1',amplitude:.2,pitchAnchor:m.degreePitchIdentity({referenceId:'ji',memberId:'c',periodIndex:0n}),knotIndex:1,displacementCents:cents(275/300),offsets:[{offsetBeats:'0/1',cents:cents(220/275)},{offsetBeats:'2/3',cents:0},{offsetBeats:'3/2',cents:cents(330/275)}]},c);
  const free=music.createSecondsEvent({id:'free',start:2,duration:1,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:cents(300)},{offsetSeconds:.5,pitch:cents(320)}]});
  const initial=JSON.parse(encodePitchDocument(createPitchDocument({project:music.createPitchContourProject({context:c,tempoMap,events:[glide,free]}),rhythm:rhythm.createReferenceCollection([{id:'main',grid:rhythm.createReferenceGrid({period:2,levels:[{id:'pulse',role:'pulse',steps:['1/3','2/3','1/3','2/3']}]})}])})));
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();await muteDrawing(page);
  await q('file').setInputFiles({name:'transform.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(initial))});await q('status').filter({hasText:'Project loaded.'}).waitFor();
  await q('view-low').fill('100');await q('view-high').fill('1000');await q('apply-view').click();
  await editCommand(page,'select-all');await menu('transform-controls');
  await choice('kind','convert');await q('transform-prepare').click();assert.match(await q('transform-error').textContent(),/explicit degree-to-interval/);
  await q('transform-convert').check();await q('transform-prepare').press('Space');await q('transform-preview').waitFor();assert.match(await q('playback-status').textContent(),/Stopped/);
  await apply();const converted=await save();assert.equal(converted.music.events[0].pitch.anchor.interval,'2:-2/1;5:1/1');
  assert.equal(converted.music.events[0].pitch.displacementCents,initial.music.events[0].pitch.displacementCents);
  await q('undo').click();assert.deepEqual(await save(),initial);
  await choice('kind','interval');await fill('interval','3/2');
  await q('transform-prepare').click();assert.match(await q('transform-error').textContent(),/explicit degree-to-interval/);
  await q('transform-convert').check();await preview();assert.equal(await page.locator('[data-transform-ghost]').count(),2);assert.deepEqual(await save(),initial);
  await menu('transform-controls');await q('transform-cancel').click();assert.equal(await page.locator('[data-transform-ghost]').count(),0);
  await preview();const ghost=await page.locator('[data-transform-ghost=glide]').getAttribute('d');await apply();assert.equal(await page.locator('[data-event-id=glide]').getAttribute('d'),ghost);
  const exact=await save();assert.equal(exact.music.events[0].pitch.anchor.kind,'interval');assert.equal(exact.music.events[0].pitch.anchor.interval,'2:-3/1;3:1/1;5:1/1');near(exact.music.events[1].pitch.knots[0].pitch,cents(450));assert.deepEqual(exact.rhythm,initial.rhythm);assert.deepEqual(exact.music.events.map(e=>e.time),initial.music.events.map(e=>e.time));
  await choice('kind','ed');await fill('period','3/1');await fill('divisions','13');await fill('steps','-7');await preview();await apply();
  const ed=await save();near(ed.music.events[1].pitch.knots[0].pitch,cents(450*3**(-7/13)));
  await choice('kind','cents');await fill('cents','-37.125');await preview();await q('transform-apply').press('Escape');await gone('transform-preview');assert.deepEqual(await save(),ed);
  await preview();await q('transform-apply').press('Enter');const translated=await save();assert.deepEqual(translated.music.events[0].pitch.anchor,ed.music.events[0].pitch.anchor);near(translated.music.events[0].pitch.displacementCents,ed.music.events[0].pitch.displacementCents-37.125);
  await q('undo').click();await q('undo').click();await q('undo').click();assert.deepEqual(await save(),initial);
  await menu('tonal-panel');await q('tonal-snap-source').selectOption('tonal');
  await page.locator('[data-tonal-reference=ji][data-tonal-field=pitchTargets]:not([data-tonal-member])').check();
  await choice('kind','quantize');await choice('event','glide');await choice('knot','1');await preview();assert.match(await q('transform-summary').textContent(),/300.0000 Hz/);
  // Session settings changes reject the preview, even without document changes.
  await q('tonal-snap-source').selectOption('off');await q('transform-preview').waitFor({state:'hidden'});assert.deepEqual(await save(),initial);
  await q('tonal-snap-source').selectOption('tonal');await preview();await apply();const quantized=await save();
  assert.deepEqual(quantized.music.events[0].pitch.anchor,initial.music.events[0].pitch.anchor);near(quantized.music.events[1].pitch.knots[0].pitch,cents(300*300/275));
  await choice('kind','retune');await q('transform-prepare').click();assert.match(await q('transform-error').textContent(),/detach/);
  await q('transform-detach').check();await preview();await apply();const retuned=await save();
  assert.ok(retuned.music.events.every(e=>e.pitch.kind==='absolute'));assert.deepEqual(retuned.music.events.map(e=>e.time),initial.music.events.map(e=>e.time));assert.deepEqual(retuned.rhythm,initial.rhythm);
  await q('undo').click();assert.deepEqual(await save(),quantized);await q('redo').click();assert.deepEqual(await save(),retuned);
  await page.locator('#recovery-status[data-state=saved]').waitFor();await page.reload();await q('status').filter({hasText:'Ready.'}).waitFor();await page.locator('#recovery-status[data-state=restore]').waitFor();await menu('recovery-menu');await q('restore-recovery').click();await q('status').filter({hasText:'Working copy restored.'}).waitFor();assert.deepEqual(await save(),retuned);
  await page.setViewportSize({width:390,height:844});await editCommand(page,'select-all');await menu('transform-controls');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const top=id=>q(id).evaluate(e=>e.getBoundingClientRect().top);assert.ok(await top('transform-kind')>await top('transform-count'),'the form opens below its heading, not over the note fields');
  assert.deepEqual(errors,[]);console.log('B03.6f transform host passed: mixed exact transpose, nonoctave ED, cents, keyboard cancel/apply, group quantize, explicit detach/retune, stale previews, undo, v5 recovery, narrow layout');
 }finally{await page.close();}
}
