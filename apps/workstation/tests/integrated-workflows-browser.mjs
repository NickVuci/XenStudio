// B.03.6g: approved user workflows not otherwise exercised end-to-end in the
// actual host in every engine. (4) non-octave reference with no target and
// explicit alias choice; (5) exact 3/2 transpose and explicit inverse on a
// mixed bound/free selection; (7) reference removal: stale preview, then
// explicit detach; narrow landscape/portrait layout and touch target size.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as m from '../../../packages/xen-math/index.mjs';
import * as music from '../../../packages/xen-music/index.mjs';
import * as rhythm from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument,encodePitchDocument} from '../pitch-document.mjs';
import {proposeTonalContext} from '../tonal-reference.mjs';
import {reveal,editCommand,muteDrawing} from './reveal-helper.mjs';
const cents=f=>1200*Math.log2(f),near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<=tol,a+' != '+b);
// Independent wire pitch: root + exact monzo key (+ period power) + displacement + offset.
const keyCents=k=>k===''?0:k.split(';').reduce((c,t)=>{const [p,e]=t.split(':'),[n,d]=e.split('/').map(Number);return c+n/d*1200*Math.log2(Number(p));},0);
function pitches(w,e){
 if(e.pitch.kind==='absolute')return e.pitch.knots.map(k=>k.pitch);
 const a=e.pitch.anchor,refs=w.pitchContext.references;let root,key;
 if(a.kind==='interval'){root=a.rootId;key=keyCents(a.interval);}
 else{const r=refs.find(x=>x.id===a.referenceId);root=r.rootId;key=keyCents(r.source.members.find(x=>x.id===a.memberId).interval)+Number(a.periodIndex)*keyCents(r.source.period);}
 const o=cents(w.pitchContext.roots.find(x=>x.id===root).hz)+key+e.pitch.displacementCents;return e.pitch.knots.map(k=>o+k.cents);
}
export async function verifyIntegratedWorkflows(browser,url){
 const page=await browser.newPage({viewport:{width:1100,height:850},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id),menu=async id=>{await reveal(page,id);if(id!=='selection-menu'&&await q(id).evaluate(el=>!!el.closest('#selection-menu'))&&!await q('selection-menu').evaluate(el=>el.open))await menu('selection-menu');if(!await q(id).evaluate(e=>e.open))await q(id).locator(':scope > summary').click();};
 async function save(){const d=page.waitForEvent('download');await q('save').click();return JSON.parse(await readFile(await (await d).path(),'utf8'));}
 async function select(id){if(await q('selection-menu').evaluate(el=>el.open))await q('selection-menu').locator(':scope > summary').click();await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();await q('canvas').scrollIntoViewIfNeeded();const hit=await page.locator('[data-event-id="'+id+'"]').evaluate(el=>{const p=el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM());return {x:p.x,y:p.y};});await page.mouse.click(hit.x,hit.y);await menu('selection-menu');}
 // Saving or clicking the roll dismisses the selection menu.
 async function choice(id,v){await menu('transform-controls');await q('transform-'+id).selectOption(v);}
 const fill=(id,v)=>q('transform-'+id).fill(v);
 async function transform(){await q('transform-prepare').click();assert.ok(await q('transform-preview').isVisible(),'preview: '+await q('transform-error').textContent());await q('transform-apply').click();await q('transform-preview').waitFor({state:'hidden'});}
 try{
  let c=proposeTonalContext(null,{kind:'create',spec:{kind:'ratios',referenceId:'ji',rootId:'R',newRoot:true,rootHz:240,period:'2/1',members:'a 1/1\nb 5/4\nc 10/8'}}).context;
  // Non-octave (tritave) reference on an independent root with an exact alias pair x = y = 5/3.
  c=proposeTonalContext(c,{kind:'create',spec:{kind:'ratios',referenceId:'tri',rootId:'T',newRoot:true,rootHz:200,period:'3/1',members:'w 1/1\nx 5/3\ny 10/6'}}).context;
  const tempoMap=rhythm.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:4,bpm:120,interpolation:'step'}]});
  const glide=music.reconstructPitchContour({anchor:'beats',id:'glide',startBeat:'1/3',durationBeats:'2/1',amplitude:.2,pitchAnchor:m.degreePitchIdentity({referenceId:'ji',memberId:'c',periodIndex:0n}),knotIndex:1,displacementCents:cents(275/300),offsets:[{offsetBeats:'0/1',cents:cents(220/275)},{offsetBeats:'2/3',cents:0},{offsetBeats:'3/2',cents:cents(330/275)}]},c);
  const free=music.createSecondsEvent({id:'free',start:2,duration:1,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:cents(330)},{offsetSeconds:.5,pitch:cents(345)}]});
  const initial=JSON.parse(encodePitchDocument(createPitchDocument({project:music.createPitchContourProject({context:c,tempoMap,events:[glide,free]}),rhythm:rhythm.createReferenceCollection([{id:'main',grid:rhythm.createReferenceGrid({period:2,levels:[{id:'pulse',role:'pulse',steps:['1/3','2/3','1/3','2/3']}]})}])})));
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();await muteDrawing(page);
  await q('file').setInputFiles({name:'workflows.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(initial))});await q('status').filter({hasText:'Project loaded.'}).waitFor();
  await q('view-low').fill('100');await q('view-high').fill('1000');await q('apply-view').click();
  // (4) Tonal snap source with no target selected: quantization refuses, nothing changes.
  await menu('tonal-panel');await q('tonal-snap-source').selectOption('tonal');assert.match(await q('tonal-state').textContent(),/0 targets/);
  await editCommand(page,'select-all');await menu('transform-controls');await choice('kind','quantize');await choice('event','free');await choice('knot','0');
  await q('transform-prepare').click();assert.match(await q('transform-error').textContent(),/eligible/i);assert.equal(await q('transform-preview').isVisible(),false);
  assert.deepEqual(await save(),initial);
  // Alias members are separate explicit choices; bind free to y (not x), preserving sound.
  await q('tonal-snap-source').selectOption('off');await select('free');await q('identity-panel').waitFor();await menu('identity-controls');
  await q('identity-target-kind').selectOption('degree');await q('identity-target-reference').selectOption('tri');
  const members=await q('identity-target-member').evaluate(s=>[...s.options].map(o=>o.value));assert.ok(members.includes('x')&&members.includes('y'),'alias members listed separately: '+members);
  await q('identity-target-member').selectOption('y');await q('identity-preview-bind').click();await q('identity-preview').waitFor();await q('identity-apply').click();await q('identity-preview').waitFor({state:'hidden'});
  const bound=await save(),fb=bound.music.events[1];
  assert.deepEqual(fb.pitch.anchor,{kind:'degree',referenceId:'tri',memberId:'y',periodIndex:'0'});pitches(bound,fb).forEach((p,i)=>near(p,initial.music.events[1].pitch.knots[i].pitch,1e-8));
  assert.deepEqual(bound.music.events[0],initial.music.events[0]);
  // (5) Exact 3/2 then explicit inverse 2/3 on the mixed selection: exact keys return, sound returns.
  await editCommand(page,'select-all');await menu('transform-controls');await choice('kind','interval');await fill('interval','3/2');await q('transform-convert').check();await transform();
  const up=await save();up.music.events.forEach((e,i)=>{const b=pitches(bound,bound.music.events[i]);pitches(up,e).forEach((p,k)=>near(p-b[k],cents(1.5),1e-8));assert.deepEqual(e.time,bound.music.events[i].time);});
  assert.equal(up.music.events[0].pitch.anchor.interval,'2:-3/1;3:1/1;5:1/1');
  await choice('kind','interval');await fill('interval','2/3');await transform();
  const back=await save();
  assert.deepEqual(back.music.events[0].pitch.anchor,{kind:'interval',rootId:'R',interval:'2:-2/1;5:1/1'});
  assert.deepEqual(back.music.events[1].pitch.anchor,{kind:'interval',rootId:'T',interval:'3:-1/1;5:1/1'});
  back.music.events.forEach((e,i)=>{assert.equal(e.pitch.displacementCents,bound.music.events[i].pitch.displacementCents);assert.deepEqual(e.pitch.knots,bound.music.events[i].pitch.knots);const b=pitches(bound,bound.music.events[i]);pitches(back,e).forEach((p,k)=>near(p,b[k],1e-8));});
  await q('undo').click();await q('undo').click();assert.deepEqual(await save(),bound);
  // (7) Remove reference tri: dependency preview becomes stale on a session change; rebuild with explicit detach.
  await menu('tonal-panel');await page.locator('[data-tonal-remove=tri]').click();await q('tonal-dependencies').waitFor();
  await page.locator('[data-dependency-action="free"]').selectOption('detach');await q('tonal-dependency-preview').click();await q('tonal-preview').waitFor();
  // Session setting change inside the panel cancels the preview.
  await q('tonal-snap-source').selectOption('tonal');await q('tonal-preview').waitFor({state:'hidden'});await q('tonal-snap-source').selectOption('off');assert.deepEqual(await save(),bound);
  // Revision change outside the panel (undo/redo ABA, same document) reports a stale preview.
  await page.locator('[data-tonal-remove=tri]').click();await q('tonal-dependencies').waitFor();
  await page.locator('[data-dependency-action="free"]').selectOption('detach');await q('tonal-dependency-preview').click();await q('tonal-preview').waitFor();
  await q('undo').click();await q('redo').click();await q('tonal-preview').waitFor({state:'hidden'});assert.match(await q('tonal-error').textContent(),/stale/i);
  assert.deepEqual(await save(),bound);
  await page.locator('[data-tonal-remove=tri]').click();await q('tonal-dependencies').waitFor();await q('tonal-dependency-preview').click();assert.match(await q('tonal-error').textContent(),/every affected/);
  await page.locator('[data-dependency-action="free"]').selectOption('detach');await q('tonal-dependency-preview').click();await q('tonal-preview').waitFor();await q('tonal-commit').click();
  const removed=await save();assert.deepEqual(removed.pitchContext.references.map(r=>r.id),['ji']);assert.equal(removed.music.events[1].pitch.kind,'absolute');
  removed.music.events[1].pitch.knots.forEach((k,i)=>near(k.pitch,pitches(bound,fb)[i],1e-8));assert.deepEqual(removed.music.events[0],bound.music.events[0]);
  await q('undo').click();assert.deepEqual(await save(),bound);await q('redo').click();assert.deepEqual(await save(),removed);
  // Narrow landscape and portrait: no horizontal overflow, 44 px transformation touch targets.
  for(const [width,height] of [[844,390],[390,844]]){
   await page.setViewportSize({width,height});await editCommand(page,'select-all');await menu('tonal-panel');await menu('transform-controls');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow at '+width+'x'+height);
   if(width<=600)for(const id of ['transform-prepare','transform-kind'])assert.ok((await q(id).boundingBox()).height>=44,id+' touch target');
  }
  assert.deepEqual(errors,[]);console.log('B03.6g integrated workflows passed: non-octave no-target, explicit alias bind, exact 3/2 and inverse on mixed selection, stale removal preview, explicit detach, undo/redo, narrow landscape/portrait');
 }finally{await page.close();}
}
