import {openCommands} from './reveal-helper.mjs';
// Real user-facing file and IndexedDB recovery workflows. All storage uses
// the actual production host and database; no direct host mutation hooks.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as m from '../../../packages/xen-math/index.mjs';
import * as music from '../../../packages/xen-music/index.mjs';
import * as rhythm from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument,encodePitchDocument,decodePitchDocument} from '../pitch-document.mjs';
const ratio=(n,d=1n)=>m.normalizeIntervalValue(m.makeRationalExpr(m.BigRational.from(n,d)));
const simple=JSON.parse(encodePitchDocument(createPitchDocument({project:music.createPitchContourProject({events:[music.createSecondsEvent({id:'plain',start:0,duration:3,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:1200*Math.log2(330)}]})]})})));
function mixed(){
 const t=m.createTuningReference({id:'t',rootHz:240,period:ratio(2n),members:[{id:'a',interval:ratio(4n,3n)},{id:'b',interval:ratio(4n,3n)}]});
 const context=m.createPitchIdentityContext([{id:'r',hz:240}],m.createPitchReferenceCollection([m.createTuningPitchReference('ref',t)]),[{referenceId:'ref',rootId:'r'}]);
 const tempoMap=rhythm.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-period'},{beat:4,bpm:120,interpolation:'step'}]});
 const bound=music.reconstructPitchContour({anchor:'beats',id:'bound',startBeat:'1/3',durationBeats:'2/1',amplitude:.2,pitchAnchor:m.degreePitchIdentity({referenceId:'ref',memberId:'b',periodIndex:-1n}),knotIndex:1,displacementCents:12.5,offsets:[{offsetBeats:'0/1',cents:-300},{offsetBeats:'1/1',cents:0},{offsetBeats:'3/2',cents:150}]},context);
 const free=music.createSecondsEvent({id:'free',start:3,duration:2,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:1200*Math.log2(330)}]});
 return JSON.parse(encodePitchDocument(createPitchDocument({project:music.createPitchContourProject({context,tempoMap,events:[bound,free]}),rhythm:rhythm.createReferenceCollection([{id:'main',grid:rhythm.createReferenceGrid({period:2,levels:[]})}])})));
}
const q=(p,id)=>p.locator('#'+id);
const ready=p=>q(p,'status').filter({hasText:'Ready.'}).waitFor();
const state=(p,s)=>p.locator('#recovery-status[data-state="'+s+'"]').waitFor();
const load=async(p,data)=>{await q(p,'file').setInputFiles({name:'project.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});await q(p,'status').filter({hasText:'Project loaded.'}).waitFor();};
async function download(p,id='save'){const d=p.waitForEvent('download');await q(p,id).click();return JSON.parse(await readFile(await (await d).path(),'utf8'));}
async function openMenu(p,id){if(id==='recovery-menu')await openCommands(p);const menu=q(p,id);if(!await menu.evaluate(el=>el.open))await menu.locator(':scope > summary').click();}
async function readSlot(p){return p.evaluate(async()=>{const {openRecoveryDatabase,createIndexedRecoveryStore}=await import('/apps/workstation/indexed-recovery-store.mjs');const store=createIndexedRecoveryStore(await openRecoveryDatabase());try{return JSON.parse(await store.read());}finally{store.close();}});}
async function selectBound(p){
 await p.locator('#draw-tool').click();await p.locator('[data-tool=select]').click();await q(p,'canvas').scrollIntoViewIfNeeded();
 const xy=await p.locator('[data-event-id="bound"]').evaluate(el=>{const t=el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM());return {x:t.x,y:t.y};});
 await p.mouse.click(xy.x,xy.y);
 // The inspector lives in Properties, collapsed by default since eb6a367.
 await openMenu(p,'selection-menu');await q(p,'inspector').waitFor();
}
export async function verifyFileRecoveryHost(browser,url){
 const context=await browser.newContext({viewport:{width:1100,height:850},acceptDownloads:true}),a=await context.newPage(),errors=[];
 let reject=false;a.on('dialog',d=>{if(reject){reject=false;return d.dismiss();}return d.accept();});a.on('pageerror',e=>errors.push(e.message));
 try{
  await a.goto(url);await ready(a);await state(a,'empty');
  const fresh=await download(a);assert.equal(fresh.format,'xen-workstation-project-v1');assert.equal(fresh.pitchContext,null);assert.deepEqual(fresh.music.events,[]);
  await load(a,simple);await state(a,'saved');assert.deepEqual(await download(a),simple);
  const original=mixed();await load(a,original);await state(a,'saved');
  const before=await readSlot(a);assert.deepEqual(JSON.parse(before.current.document),original);
  await selectBound(a);await q(a,'event-gain').fill('.35');await q(a,'event-gain').press('Enter');
  await state(a,'saved');const edited=await readSlot(a);
  assert.equal(edited.current.dirty,true);assert.deepEqual(JSON.parse(edited.previous.document),original);
  const current=JSON.parse(edited.current.document);assert.deepEqual(current.music.events[0].pitch,original.music.events[0].pitch);
  assert.equal(encodePitchDocument(decodePitchDocument(JSON.stringify(current))),JSON.stringify(current));
  // Invalid load leaves working document, history, canvas, and recovery unchanged.
  await q(a,'play').click();await q(a,'playback-status').filter({hasText:'Playing.'}).waitFor();
  const shape=await a.locator('[data-event-id="bound"]').getAttribute('d'),bad=structuredClone(current);bad.pitchContext.roots=[];
  await q(a,'file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(bad))});
  await q(a,'status').filter({hasText:'Load:'}).waitFor();assert.equal(await a.locator('[data-event-id="bound"]').getAttribute('d'),shape);
  assert.equal(await q(a,'undo').isEnabled(),true);assert.match(await q(a,'document-state').textContent(),/Unsaved/);assert.deepEqual(await readSlot(a),edited);
  assert.equal(await q(a,'pause').isEnabled(),true,'invalid load must not stop active transport');await q(a,'stop').click();
  // A malformed UTF-8 string that File.text() would silently repair is
  // rejected by the same strict byte decoder used for all real imports.
  const malformed=Buffer.from(JSON.stringify(simple).replace('"plain"','"BADUTF8"'));
  const marker=malformed.indexOf(Buffer.from('BADUTF8'));malformed[marker]=0xff;
  await q(a,'file').setInputFiles({name:'invalid-utf8.json',mimeType:'application/json',buffer:malformed});
  await q(a,'status').filter({hasText:'Load:'}).waitFor();
  assert.equal(await a.locator('[data-event-id="bound"]').getAttribute('d'),shape);
  assert.deepEqual(await readSlot(a),edited);
  // Restore prior generation through the actual disclosure, no automatic load.
  await a.reload();await ready(a);await state(a,'restore');assert.equal(await a.locator('[data-event-id]').count(),0);
  await openMenu(a,'recovery-menu');await q(a,'recovery-source').selectOption('previous');await q(a,'restore-recovery').click();
  await q(a,'status').filter({hasText:'Working copy restored.'}).waitFor();
  assert.equal(await q(a,'undo').isDisabled(),true);assert.equal(await q(a,'document-state').textContent(),'No changes since export/load');
  const restored=await download(a);assert.deepEqual(restored,original);await state(a,'saved');
  // New tab must not overwrite the active session's pending generation.
  const b=await context.newPage();b.on('dialog',d=>d.accept());b.on('pageerror',e=>errors.push(e.message));
  await b.goto(url);await ready(b);await state(b,'restore');await openMenu(b,'recovery-menu');
  await q(b,'recovery-source').selectOption('current');await q(b,'restore-recovery').click();await q(b,'status').filter({hasText:'Working copy restored.'}).waitFor();
  const winner=await readSlot(b);
  // A focus-triggered check is deterministic even without BroadcastChannel.
  await a.evaluate(()=>window.dispatchEvent(new Event('focus')));await state(a,'conflict');
  await selectBound(a);await q(a,'event-gain').fill('.6');await q(a,'event-gain').press('Enter');
  const manual=await download(a);assert.equal(manual.music.events[0].amplitude,.6);assert.deepEqual(await readSlot(b),winner);
  await openMenu(a,'recovery-menu');assert.equal(await q(a,'reopen-recovery').isVisible(),true);
  await q(a,'reopen-recovery').click();await state(a,'restore');assert.equal(await a.locator('[data-event-id="bound"]').count(),1);
  // The reconnect is explicit and leaves the in-memory edit intact. Now
  // discard the pending copy, then exercise a delayed file read with a real
  // intervening inspector edit. It must not replace the newer document.
  await q(a,'discard-recovery').click();await q(a,'restore-recovery').waitFor({state:'hidden'});
  await selectBound(a);
  await a.evaluate(()=>{const read=File.prototype.arrayBuffer;File.prototype.arrayBuffer=function(){const file=this;return new Promise(resolve=>{window.__releaseProjectRead=()=>resolve(read.call(file));});};});
  await q(a,'file').setInputFiles({name:'delayed.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(simple))});
  await a.waitForFunction(()=>typeof window.__releaseProjectRead==='function');
  await q(a,'event-gain').fill('.7');await q(a,'event-gain').press('Enter');
  await a.evaluate(()=>window.__releaseProjectRead());
  await q(a,'status').filter({hasText:'Load cancelled; document changed while reading.'}).waitFor();
  assert.equal((await download(a)).music.events[0].amplitude,.7);
  assert.deepEqual(errors,[]);
  console.log('B03.6c file/recovery host passed: empty start, project save/load, mixed save, loss report, failed load, previous generation, conflict, manual export, reconnect');
 }finally{await context.close();}
 // Denied IDB must not prevent manual save and load.
 const fallback=await browser.newContext({viewport:{width:1100,height:850},acceptDownloads:true}),f=await fallback.newPage();
 try{
  await f.addInitScript(()=>{Object.defineProperty(window,'indexedDB',{configurable:true,value:undefined});});
  f.on('dialog',d=>d.accept());await f.goto(url);await ready(f);await state(f,'unavailable');
  assert.equal((await download(f)).format,'xen-workstation-project-v1');
  await load(f,simple);assert.deepEqual(await download(f),simple);
  console.log('B03.6c storage-denied manual save/load passed');
 }finally{await fallback.close();}
 // Corrupt the active document with a real CAS while retaining a valid
 // previous generation. Raw export must preserve the malformed bytes;
 // rejecting current must not change the working composition.
 const corruptContext=await browser.newContext({viewport:{width:1100,height:850},acceptDownloads:true}),p=await corruptContext.newPage();
 try{
  p.on('dialog',d=>d.accept());await p.goto(url);await ready(p);await state(p,'empty');
  await load(p,mixed());await state(p,'saved');
  await selectBound(p);await q(p,'event-gain').fill('.4');await q(p,'event-gain').press('Enter');await state(p,'saved');
  const broken=await p.evaluate(async()=>{
   const {openRecoveryDatabase,createIndexedRecoveryStore}=await import('/apps/workstation/indexed-recovery-store.mjs');
   const store=createIndexedRecoveryStore(await openRecoveryDatabase());
   try{const old=await store.read(),r=JSON.parse(old);r.current.document='{broken';r.generation++;r.nonce='corrupt-test';const raw=JSON.stringify(r);
    if(!await store.compareAndSwap(old,raw))throw Error('fixture CAS failed');return raw;
   }finally{store.close();}
  });
  await p.reload();await ready(p);await state(p,'restore');await openMenu(p,'recovery-menu');
  const raw=await download(p,'export-recovery-raw');assert.equal(raw.indexed,broken);
  await q(p,'recovery-source').selectOption('current');await q(p,'restore-recovery').click();
  await q(p,'status').filter({hasText:'Recovery:'}).waitFor();assert.equal(await p.locator('[data-event-id]').count(),0);
  await q(p,'recovery-source').selectOption('previous');await q(p,'restore-recovery').click();
  await q(p,'status').filter({hasText:'Working copy restored.'}).waitFor();assert.deepEqual(await download(p),mixed());
  console.log('B03.6c corrupt current rejected, raw bytes exported, valid previous restored');
 }finally{await corruptContext.close();}
}
