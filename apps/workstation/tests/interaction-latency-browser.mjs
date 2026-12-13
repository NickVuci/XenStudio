// B.03.6g: actual-browser interactive latency, measured separately from
// capacity benchmarks. Representative fixture: 200 events / 2000 native knots
// (40 degree-bound, 160 absolute) with nonlinear tempo and a rhythm grid.
// Handler cost is measured in-page between capture and bubble listeners on
// window around real Playwright input; frame intervals come from a rAF loop.
// Targets are soft (p95 <=50 ms edit, <=16.7 ms viewport): reported, never
// asserted, because shared CI runners are not reference hardware.
import assert from 'node:assert/strict';
import * as m from '../../../packages/xen-math/index.mjs';
import * as music from '../../../packages/xen-music/index.mjs';
import * as rhythm from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument,encodePitchDocument} from '../pitch-document.mjs';
import {proposeTonalContext} from '../tonal-reference.mjs';
import {reveal,muteDrawing} from './reveal-helper.mjs';
const cents=f=>1200*Math.log2(f);
function fixture(){
 const c=proposeTonalContext(null,{kind:'create',spec:{kind:'ratios',referenceId:'ji',rootId:'R',newRoot:true,rootHz:240,period:'2/1',members:'a 1/1\nb 9/8\nc 5/4\nd 3/2\ne 5/3'}}).context;
 const tempoMap=rhythm.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:32,bpm:120,interpolation:'step'}]});
 const events=[];
 for(let i=0;i<200;i++){
  const start=i*.15,base=180+(i%40)*6;
  if(i%5===0)events.push(music.reconstructPitchContour({anchor:'seconds',id:'e'+i,start,duration:.6,amplitude:.1,pitchAnchor:m.degreePitchIdentity({referenceId:'ji',memberId:'abcde'[(i/5)%5],periodIndex:0n}),knotIndex:0,displacementCents:3.5,
   offsets:Array.from({length:10},(_,k)=>({offsetSeconds:k*.05,cents:k*4}))},c));
  else events.push(music.createSecondsEvent({id:'e'+i,start,duration:.6,amplitude:.1,pitchCurve:Array.from({length:10},(_,k)=>({offsetSeconds:k*.05,pitch:cents(base)+k*4}))}));
 }
 return JSON.parse(encodePitchDocument(createPitchDocument({project:music.createPitchContourProject({context:c,tempoMap,events}),rhythm:rhythm.createReferenceCollection([{id:'main',grid:rhythm.createReferenceGrid({period:2,levels:[{id:'pulse',role:'pulse',steps:['1/2','1/2','1/2','1/2']}]})}])})));
}
const stats=a=>{const s=[...a].sort((x,y)=>x-y),q=p=>s.length?s[Math.min(s.length-1,Math.ceil(p*s.length)-1)]:null;return {n:s.length,p50:q(.5),p95:q(.95),max:s.at(-1)??null};};
const round=o=>JSON.parse(JSON.stringify(o,(k,v)=>typeof v==='number'?Math.round(v*1000)/1000:v));
export async function measureInteractionLatency(browser,url,engine){
 const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 // Properties is collapsed by default (eb6a367); open it before a disclosure inside it.
 const q=id=>page.locator('#'+id),menu=async id=>{await reveal(page,id);if(id!=='selection-menu'&&await q(id).evaluate(el=>!!el.closest('#selection-menu'))&&!await q('selection-menu').evaluate(el=>el.open))await menu('selection-menu');if(!await q(id).evaluate(e=>e.open))await q(id).locator(':scope > summary').click();};
 const phase=p=>page.evaluate(p=>{window.__phase=p;},p);
 try{
  const doc=fixture();
  assert.equal(doc.music.events.length,200);assert.equal(doc.music.events.reduce((n,e)=>n+e.pitch.knots.length,0),2000);
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();await muteDrawing(page);
  await q('file').setInputFiles({name:'latency.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});await q('status').filter({hasText:'Project loaded.'}).waitFor();
  await page.evaluate(()=>{
   window.__lat={};window.__phase=null;window.__frames=[];window.__idb=[];const open=new Map();
   for(const type of ['wheel','pointermove','pointerup','click']){
    // Stack per type: handlers may dispatch nested events (Save clicks a
    // download link); only the outermost dispatch is recorded.
    window.addEventListener(type,()=>{if(window.__phase)(open.get(type)??open.set(type,[]).get(type)).push(performance.now());},true);
    window.addEventListener(type,()=>{const stack=open.get(type);if(!stack?.length)return;const t=stack.pop();if(stack.length||!window.__phase)return;const now=performance.now();(window.__lat[window.__phase+':'+type]??=[]).push(now-t);if(/commit$/.test(window.__phase))window.__committed=now;});
   }
   const loop=t=>{if(window.__phase)window.__frames.push([window.__phase,t]);requestAnimationFrame(loop);};requestAnimationFrame(loop);
   // Commit-to-acknowledged recovery write, including the host's 400 ms coalescing.
   const status=document.getElementById('recovery-status');window.__committed=null;
   new MutationObserver(()=>{if(status.dataset.state==='saved'&&window.__committed!==null){window.__idb.push(performance.now()-window.__committed);window.__committed=null;}}).observe(status,{attributes:true,attributeFilter:['data-state']});
  });
  // Viewport: pan and zoom over the plot; render is synchronous in the handler.
  await q('canvas').scrollIntoViewIfNeeded();const box=await q('canvas').boundingBox(),cx=box.x+box.width*.6,cy=box.y+box.height*.5;
  await page.mouse.move(cx,cy);await phase('viewport');
  for(let i=0;i<60;i++){
   if(i%3===2){await page.keyboard.down('Control');await page.mouse.wheel(0,i%2?100:-100);await page.keyboard.up('Control');}
   else await page.mouse.wheel(i%2?40:-40,i%2?100:-100);
  }
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await phase(null);await q('view-menu').click();await q('fit').click();
  // Native drag gestures through the coordinator (plan per move, commit on release).
  await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();
  for(let i=0;i<5;i++){
   const id='e'+(101+i*2),path=page.locator(`[data-event-id="${id}"]`),before=await path.getAttribute('d');
   // Neighbouring events' hit areas overlap in this dense fixture; press where
   // the target itself is topmost, nearest its midpoint, so the gesture grabs it.
   const hit=await path.evaluate((el,id)=>{
    const L=el.getTotalLength();
    for(const f of [.5,.45,.55,.4,.6,.35,.65,.3,.7,.25,.75,.2,.8]){
     const p=el.getPointAtLength(L*f).matrixTransform(el.getScreenCTM()),top=document.elementFromPoint(p.x,p.y);
     if((top?.dataset.hitId??top?.dataset.eventId)===id)return {x:p.x,y:p.y};
    }
    throw Error('no exposed point on '+id);
   },id);
   await page.mouse.move(hit.x,hit.y);await phase('gesture');await page.mouse.down();
   await page.mouse.move(hit.x+24,hit.y-6,{steps:20});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
   await phase('commit');await page.mouse.up();await phase(null);
   assert.notEqual(await path.getAttribute('d'),before,'drag changed '+id);
  }
  await page.locator('#recovery-status[data-state=saved]').waitFor();
  // Reference retune with 40 dependent events: explicit follow, preview and commit.
  await menu('tonal-panel');await menu('tonal-roots');
  for(let i=0;i<5;i++){
   await page.locator('[data-tonal-root-hz=R]').fill(String(i%2?240:250));
   await phase('retune-plan');await page.locator('[data-tonal-root-preview=R]').click();
   await q('tonal-dependencies').waitFor();await q('tonal-dependency-follow').click();await q('tonal-dependency-preview').click();await q('tonal-preview').waitFor();
   await phase('retune-commit');await q('tonal-commit').click();await phase(null);
   await q('tonal-preview').waitFor({state:'hidden'});await page.locator('#recovery-status[data-state=saved]').waitFor();
  }
  // Save: click handler includes canonical encode and Blob creation.
  // Alternate undo/redo so each save encodes a different revision.
  for(let i=0;i<10;i++){await q(i%2?'redo':'undo').click();const d=page.waitForEvent('download');await phase('save');await q('save').click();await phase(null);await d;}
  const raw=await page.evaluate(()=>({lat:window.__lat,frames:window.__frames,idb:window.__idb}));
  const intervals={};let prev=null;
  for(const [p,t] of raw.frames){if(prev&&prev[0]===p)(intervals[p]??=[]).push(t-prev[1]);prev=[p,t];}
  const viewportFrames=intervals.viewport??[];
  const report=round({engine,fixture:{events:200,knots:2000,bound:40},
   viewportRenderMs:stats(raw.lat['viewport:wheel']??[]),viewportFrameIntervalMs:stats(viewportFrames),viewportFrameMisses:viewportFrames.filter(x=>x>25).length,
   gestureMoveMs:stats(raw.lat['gesture:pointermove']??[]),gestureFrameMisses:(intervals.gesture??[]).filter(x=>x>25).length,gestureCommitMs:stats(raw.lat['commit:pointerup']??[]),
   retunePlanMs:stats([...(raw.lat['retune-plan:click']??[])]),retuneCommitMs:stats(raw.lat['retune-commit:click']??[]),
   saveEncodeMs:stats(raw.lat['save:click']??[]),idbCommitToSavedMs:stats(raw.idb),idbCoalesceMs:400});
  for(const k of ['viewportRenderMs','gestureMoveMs','gestureCommitMs','retunePlanMs','retuneCommitMs','saveEncodeMs','idbCommitToSavedMs'])assert.ok(report[k].n>0,engine+' measured '+k);
  assert.deepEqual(errors,[]);
  console.log('INTERACTION_LATENCY '+JSON.stringify(report));
  return report;
 }finally{await page.close();}
}
