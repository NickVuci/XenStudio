// Real visible reference controls; no host mutation hooks.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as m from '../../../packages/xen-math/index.mjs';
import * as music from '../../../packages/xen-music/index.mjs';
import * as rhythm from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument,encodePitchDocument} from '../pitch-document.mjs';
import {reveal,editCommand,muteDrawing} from './reveal-helper.mjs';
const ratio=(n,d=1n)=>m.normalizeIntervalValue(m.makeRationalExpr(m.BigRational.from(n,d)));
const cents=f=>1200*Math.log2(f),near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' != '+b);
export async function verifyTonalHost(browser,url){
 const page=await browser.newPage({viewport:{width:1100,height:850},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id);
 const menu=async id=>{await reveal(page,id);if(id!=='selection-menu'&&await q(id).evaluate(el=>!!el.closest('#selection-menu'))&&!await q('selection-menu').evaluate(el=>el.open))await menu('selection-menu');if(!await q(id).evaluate(el=>el.open))await q(id).locator(':scope > summary').click();};
 const field=(id,value)=>q('tonal-'+id).fill(String(value));
 const choice=(id,value)=>q('tonal-'+id).selectOption(value);
 const box=(r,f,m)=>page.locator('[data-tonal-reference="'+r+'"][data-tonal-field="'+f+'"]'+(m?'[data-tonal-member="'+m+'"]':':not([data-tonal-member])'));
 async function save(){const d=page.waitForEvent('download');await q('save').click();return JSON.parse(await readFile(await (await d).path(),'utf8'));}
 async function load(data){await q('file').setInputFiles({name:'tonal.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});await q('status').filter({hasText:'Project loaded.'}).waitFor();}
 async function add(id,kind,values){
  await menu('tonal-panel');await menu('tonal-create');await field('reference-id',id);await choice('kind',kind);
  for(const [k,v] of Object.entries(values)){if(['root-choice','source','ed-preset'].includes(k))await choice(k,v);else await field(k,v);}
  await q('tonal-preview-create').click();await q('tonal-preview').waitFor();await q('tonal-commit').click();
  await page.locator('[data-tonal-ref="'+id+'"]').waitFor();
 }
 async function draw(t=.3,freq=302){
  await q('canvas').scrollIntoViewIfNeeded();const rect=await q('canvas').boundingBox(),plot=await page.locator('#plot-clip rect').evaluate(e=>({left:Number(e.getAttribute('x')),width:Number(e.getAttribute('width'))}));
  const low=Number(await q('view-low').inputValue()),high=Number(await q('view-high').inputValue());
  const point=(a,hz)=>({x:rect.x+(plot.left+a*plot.width)*rect.width/1000,y:rect.y+(418-390*(Math.log2(hz/low)/Math.log2(high/low)))*rect.height/440});
  const a=point(t,freq),b=point(t+.08,freq);await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(b.x,b.y,{steps:5});await page.mouse.up();
 }
 try{
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();assert.equal(await q('tonal-panel').evaluate(el=>el.open),false);
  await muteDrawing(page);
  await add('edo22','equal',{'root-choice':'','new-root-id':'R','new-root-hz':'240','ed-preset':'22'});
  assert.equal(await box('edo22','pitchVisible').isChecked(),true);assert.equal(await box('edo22','pitchTargets').isChecked(),false);
  assert.equal(await q('tonal-snap-source').inputValue(),'off');
  await choice('snap-source','tonal');await draw();
  assert.match(await q('status').textContent(),/eligible pitch guide/);assert.equal(await page.locator('[data-event-id]').count(),0);
  await box('edo22','pitchTargets').check();await box('edo22','pitchVisible').uncheck();
  assert.equal(await page.locator('.tonal-guide').count(),0);
  await draw(.2,302);let first=await save();assert.equal(first.music.events.length,1);
  assert.equal(first.music.events[0].pitch.kind,'absolute');near(first.music.events[0].pitch.knots[0].pitch,cents(240*2**(7/22)));
  // Native curve points snap to the same exact tuning, but remain absolute.
  await page.locator('#draw-tool').click();await page.locator('[data-tool=curve]').click();
  await q('canvas').scrollIntoViewIfNeeded();const rect=await q('canvas').boundingBox(),plot=await page.locator('#plot-clip rect').evaluate(e=>({left:Number(e.getAttribute('x')),width:Number(e.getAttribute('width'))}));
  const low=Number(await q('view-low').inputValue()),high=Number(await q('view-high').inputValue());
  const point=(a,hz)=>({x:rect.x+(plot.left+a*plot.width)*rect.width/1000,y:rect.y+(418-390*(Math.log2(hz/low)/Math.log2(high/low)))*rect.height/440});
  const start=point(.35,270);await page.mouse.move(start.x,start.y);await page.mouse.down();
  for(const [t,f] of [[.4,300],[.45,340],[.5,375]]){const p=point(t,f);await page.mouse.move(p.x,p.y,{steps:4});}
  await page.mouse.up();first=await save();assert.equal(first.music.events.length,2);
  const curve=first.music.events[1];assert.equal(curve.pitch.kind,'absolute');assert.ok(curve.pitch.knots.length>2);
  for(const k of curve.pitch.knots){const steps=(k.pitch-cents(240))*22/1200;near(steps,Math.round(steps),1e-8);}
  // Pitch-only group movement preserves the contour and both absolute identities.
  await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();await editCommand(page,'select-all');await q('canvas').scrollIntoViewIfNeeded();
  const hit=await page.locator('[data-event-id="'+first.music.events[0].id+'"]').evaluate(el=>{const p=el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM());return {x:p.x,y:p.y};});
  await page.mouse.move(hit.x,hit.y);await page.mouse.down();await page.mouse.move(hit.x,hit.y-22,{steps:8});await page.mouse.up();
  const moved=await save(),delta=moved.music.events[0].pitch.knots[0].pitch-first.music.events[0].pitch.knots[0].pitch;
  assert.ok(Math.abs(delta)>1);near(delta*22/1200,Math.round(delta*22/1200),1e-8);
  moved.music.events.forEach((event,i)=>{assert.equal(event.pitch.kind,'absolute');assert.deepEqual(event.time,first.music.events[i].time);event.pitch.knots.forEach((k,j)=>near(k.pitch-first.music.events[i].pitch.knots[j].pitch,delta));});
  first=moved;await page.locator('#draw-tool').click();await page.locator('[data-tool=note]').click();
  await box('edo22','pitchVisible').check();await box('edo22','pitchTargets').uncheck();
  assert.match(await q('document-state').textContent(),/No changes/);assert.ok(await page.locator('.tonal-guide').count()>0);
  await add('tritave','equal',{'root-choice':'R','ed-preset':'13'});
  await add('ji','ratios',{'root-choice':'R',period:'2/1',members:'a 1/1\nb 5/4\nc 10/8'});
  await add('independent','duplicate',{'root-choice':'','new-root-id':'S','new-root-hz':240,source:'ji'});
  assert.ok(await page.locator('.tonal-guide[data-tonal-coincidence=numeric]').count()>0);
  await menu('tonal-coincidences');
  // HTML details dispatches toggle asynchronously; wait for the actual expected
  // projection option, not a timeout, before retaining every original assertion.
  await q('tonal-coincidence-choice').locator('option').filter({hasText:'300.0000 Hz'}).waitFor({state:'attached'});
  const opts=await q('tonal-coincidence-choice').locator('option').allTextContents();
  assert.ok(opts.length>0);
  const coincidence=opts.findIndex(x=>x.includes('300.0000 Hz'));
  assert.ok(coincidence>=0,'300 Hz coincidence must remain inspectable');await q('tonal-coincidence-choice').selectOption(String(coincidence));assert.match(await q('tonal-coincidence-members').textContent(),/ji\/b/);assert.match(await q('tonal-coincidence-members').textContent(),/independent\/c/);
  await q('tonal-coincidences').locator(':scope > summary').click();
  await add('finite','ratios',{'root-choice':'R',period:'',members:'low 3/4\nhigh 7/3'});
  await add('chain','generator',{'root-choice':'R',period:'3/1',generator:'3/2',seed:'1/1',start:-2,count:5});
  await menu('tonal-create');await field('reference-id','mode');await choice('kind','scale');await choice('root-choice','R');await choice('source','edo22');
  await menu('tonal-scale-picker');await q('tonal-scale-none').click();
  for(const id of ['step-0','step-7','step-13'])await page.locator('[data-tonal-scale-member="'+id+'"]').check();
  assert.equal(await q('tonal-member-ids').inputValue(),'step-0 step-7 step-13');
  await field('mode',1);await q('tonal-preview-create').click();await q('tonal-preview').waitFor();await q('tonal-commit').click();
  await add('mos','mos',{'root-choice':'R',period:'3/1',large:5,small:2,'large-weight':1,'small-weight':0,rotation:2,mode:''});
  const all=await save();assert.equal(all.pitchContext.roots.length,2);assert.equal(all.pitchContext.references.length,8);
  assert.deepEqual(all.music.events,first.music.events);assert.equal(all.pitchContext.references.find(r=>r.id==='mos').source.recipe.members.length,7);
  await menu('tonal-roots');await page.locator('[data-tonal-root-hz=R]').fill('260');await page.locator('[data-tonal-root-preview=R]').click();
  await q('tonal-preview').waitFor();assert.equal(await q('tonal-dependencies').isHidden(),true);assert.match(await q('tonal-preview-summary').textContent(),/7 references follow/);await q('tonal-commit').click();
  const changed=await save();assert.equal(changed.pitchContext.roots.find(r=>r.id==='R').hz,260);assert.equal(changed.pitchContext.roots.find(r=>r.id==='S').hz,240);assert.deepEqual(changed.music,all.music);
  await q('undo').click();assert.deepEqual(await save(),all);await q('redo').click();assert.deepEqual(await save(),changed);
  await load(changed);assert.deepEqual(await save(),changed);assert.equal(await q('tonal-snap-source').inputValue(),'off');
  await choice('snap-source','off');await draw(.45,315);const free=await save();assert.equal(free.music.events.length,3);assert.equal(free.music.events[2].pitch.kind,'absolute');
  // Loaded temperament fixture: no authoring matrix controls; root change
  // must preserve its recipe and keep the middle native anchor unchanged.
  const subgroup=m.createTemperamentSubgroup([ratio(2n),ratio(3n),ratio(5n)]),mapping=m.createRegularTemperamentMapping(subgroup,[[1n,1n,0n],[0n,1n,4n]]);
  const tuning=m.createTemperamentGeneratorTuning(mapping,[ratio(2n),m.powerIntervalValue(ratio(5n),m.BigRational.from(1n,4n))]);
  const scale=m.createScaleFromTemperament({id:'meantone',period:ratio(2n),tuning,members:[{id:'just',interval:ratio(5n,4n)},{id:'pyth',interval:ratio(81n,64n)}]});
  const context=m.createPitchIdentityContext([{id:'R',hz:240}],m.createPitchReferenceCollection([m.createScalePitchReference('temp',scale,240)]),[{referenceId:'temp',rootId:'R'}]);
  const tempoMap=rhythm.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:2,bpm:120,interpolation:'step'}]});
  const bound=music.reconstructPitchContour({anchor:'beats',id:'bound',startBeat:'0/1',durationBeats:'2/1',amplitude:.2,pitchAnchor:m.degreePitchIdentity({referenceId:'temp',memberId:'pyth',periodIndex:0n}),knotIndex:1,displacementCents:12.5,offsets:[{offsetBeats:'0/1',cents:-100},{offsetBeats:'1/1',cents:0}]},context);
  const doc=JSON.parse(encodePitchDocument(createPitchDocument({project:music.createPitchContourProject({context,tempoMap,events:[bound]}),rhythm:rhythm.createReferenceCollection([{id:'main',grid:rhythm.createReferenceGrid({period:2,levels:[]})}])})));
  await load(doc);await menu('tonal-panel');await menu('tonal-roots');await box('temp','pitchVisible').check();await box('temp','pitchTargets').check();
  assert.ok(await page.locator('.tonal-guide[data-tonal-coincidence=exact]').count()>0);
  await page.locator('[data-tonal-remove=temp]').click();await q('tonal-dependencies').waitFor();assert.match(await q('tonal-error').textContent(),/explicit action/);await q('tonal-dependency-cancel').click();
  await page.locator('[data-tonal-root-hz=R]').fill('260');await page.locator('[data-tonal-root-preview=R]').click();
  await q('tonal-dependencies').waitFor();await q('tonal-dependency-follow').click();await q('tonal-dependency-preview').click();await q('tonal-preview').waitFor();assert.match(await q('tonal-preview-summary').textContent(),/1 affected anchored events/);
  await choice('snap-source','tonal');await q('tonal-preview').waitFor({state:'hidden'});await choice('snap-source','off');assert.equal(await page.locator('[data-tonal-ghost=bound]').count(),0);
  await page.locator('[data-tonal-root-preview=R]').click();await q('tonal-dependency-follow').click();await q('tonal-dependency-preview').click();await q('tonal-preview').waitFor();
  assert.ok(await page.locator('[data-tonal-ghost=bound]').count()>0);
  await q('tonal-commit').click();const retuned=await save();
  assert.deepEqual(retuned.pitchContext.references,doc.pitchContext.references);assert.deepEqual(retuned.music,doc.music);
  assert.equal(retuned.pitchContext.roots[0].hz,260);
  await page.locator('#recovery-status[data-state=saved]').waitFor();await page.reload();await q('status').filter({hasText:'Ready.'}).waitFor();await page.locator('#recovery-status[data-state=restore]').waitFor();
  await menu('recovery-menu');await q('restore-recovery').click();await q('status').filter({hasText:'Working copy restored.'}).waitFor();assert.deepEqual(await save(),retuned);
  await page.setViewportSize({width:390,height:844});await menu('tonal-panel');await menu('tonal-create');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
  console.log('B03.6d tonal host passed: exact ED/JI/finite/generator/MOS/scale, independent targets, absolute draw, shared roots, temperament preview, undo/recovery, narrow layout');
 }finally{await page.close();}
}
