// B.07.4 Tempo section and tempo lane: point table ⇄ exact text equality,
// preview and revert, playhead read-out, lane alignment with the piano roll,
// drag with snapshot inversion, Escape cancel, add and delete points, stale
// drafts, limits and reload. Tempo edits never move seconds-anchored notes.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {seekTo,openMenu} from './reveal-helper.mjs';
import {openRhythmRail} from './rhythm-rail-helpers.mjs';
const MAP='xen-tempo-map-v1';
const tempo=(points,startSeconds='0/1')=>({format:MAP,startSeconds,points:points.map(([beat,bpm,interpolation])=>({beat,bpm,interpolation}))});
function project(map){
 return {format:'xen-workstation-project-v1',pitchContext:null,rhythm:null,music:{format:'xen-music-contour-v1',tempoMap:map,events:[
  {id:'secs',time:{kind:'seconds',start:.5,duration:1},amplitude:.1,pitch:{kind:'absolute',knots:[{offsetSeconds:0,pitch:6000}]}},
  {id:'beat',time:{kind:'beats',startBeat:'1/1',durationBeats:'2/1'},amplitude:.1,pitch:{kind:'absolute',knots:[{offsetBeats:'0/1',pitch:6200},{offsetBeats:'2/1',pitch:6400}]}}
 ]}};
}
export async function verifyRhythmTempo(browser,url){
 const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id),row=(i,f)=>page.locator('[data-point-row="'+i+'"] [data-field="'+f+'"]'),point=i=>page.locator('.tempo-point[data-point-index="'+i+'"]');
 async function save(){const d=page.waitForEvent('download');await openMenu(page);await q('save').click();return JSON.parse(await readFile(await (await d).path(),'utf8'));}
 async function load(doc){await q('file').setInputFiles({name:'tempo.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});await q('status').filter({hasText:'Project loaded.'}).waitFor();}
 const seek=t=>seekTo(page,t);
 const undoLabel=()=>q('undo').getAttribute('aria-label');
 // Client x of the playhead on the canvas and in the lane, read in one task
 // after two frames: the lane is redrawn as a whole, so never hold a stale node.
 async function playheadXs(){return page.evaluate(async()=>{
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const at=l=>{if(!l)return null;const p=l.ownerSVGElement.createSVGPoint();p.x=+l.getAttribute('x1');p.y=0;return p.matrixTransform(l.getScreenCTM()).x;};
  return [at(document.querySelector('.xenroll-playhead .playhead')),at(document.querySelector('#rhythm-tempo-graph .tempo-playhead'))];
 });}
 async function laneX(){return (await playheadXs())[1];}
 const pointCenter=async i=>{const b=await point(i).boundingBox();return {x:b.x+b.width/2,y:b.y+b.height/2};};
 try{
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
  await openRhythmRail(page);await page.locator('[data-rhythm-section="tempo"]').click();
  // Free time: the table offers the default point; applying it creates the map.
  assert.match(await q('rhythm-tempo-mode').textContent(),/No tempo map/);
  assert.equal(await row(0,'bpm').inputValue(),'120');assert.equal(await q('rhythm-points-apply').isDisabled(),false);
  await q('rhythm-points-apply').click();
  assert.equal(await undoLabel(),'Undo: Set tempo map');assert.equal(await q('rhythm-tempo-mode').textContent(),'Constant tempo · ♩ = 120 from beat 0 at 0 s.');
  assert.equal(await q('rhythm-points-apply').isDisabled(),true,'nothing to apply');

  await load(project(tempo([['0/1','60/1','step']])));
  const base=await save();
  assert.equal(await q('rhythm-tempo-playhead').textContent(),'Playhead ♩ = 60');
  // + Point at the playhead (2 s = beat 2 at 60 BPM), then edit the draft.
  await seek(2);await q('rhythm-point-add').click();
  assert.equal(await page.locator('[data-point-row]').count(),2);assert.equal(await row(1,'beat').inputValue(),'2');assert.equal(await row(1,'bpm').inputValue(),'60');
  await row(0,'interpolation').selectOption('linear-bpm');await row(1,'bpm').fill('120');
  assert.equal(await q('rhythm-tempo-impact').textContent(),'Preview: 1 beat-anchored note will move; 1 seconds note stays in place.');
  assert.deepEqual(await save(),base,'a draft never changes the document');
  // An invalid value marks its cell, disables Apply and keeps the document.
  await row(1,'bpm').fill('0');
  assert.equal(await row(1,'bpm').getAttribute('aria-invalid'),'true');assert.equal(await q('rhythm-points-apply').isDisabled(),true);
  assert.match(await q('rhythm-tempo-message').textContent(),/Row 2 ♩ must be greater than zero/);
  await row(1,'bpm').press('Escape');
  assert.equal(await page.locator('[data-point-row]').count(),1,'Escape reverts the draft');assert.deepEqual(await save(),base);
  await q('rhythm-point-add').click();await row(0,'interpolation').selectOption('linear-bpm');await row(1,'bpm').fill('120');await row(1,'bpm').press('Enter');
  assert.equal(await undoLabel(),'Undo: Set tempo points');
  const table=await save();
  assert.deepEqual(table.music.tempoMap,tempo([['0/1','60/1','linear-bpm'],['2/1','120/1','step']]));
  assert.deepEqual(table.music.events,base.music.events,'stored events are untouched; beat notes re-realize');
  // R-025: the exact-text editor commits the identical canonical map.
  await q('undo').click();await q('rhythm-tempo-points').fill('0 60 linear-bpm\n2 120 step');await q('rhythm-map-apply').click();
  assert.deepEqual(await save(),table);
  assert.equal(await q('rhythm-tempo-mode').textContent(),'Variable tempo · 2 points (linear bpm) · ♩ 60 → 120.');

  // Lane actions stay disabled while the displayed draft has different point indices.
  await load(project(tempo([['0/1','60/1','step'],['4/1','120/1','step']])));
  await q('rhythm-tempo-lane-toggle').check();await seek(2);await q('rhythm-point-add').click();
  assert.equal(await row(1,'beat').inputValue(),'2');
  assert.match(await q('rhythm-lane-note').textContent(),/Showing the point draft: Apply or Revert it to edit in the lane/);
  // Draft points are drawn as a non-interactive preview: no committed index, nothing to focus or Delete.
  const draftBase=await save(),draftUndo=await undoLabel();
  assert.equal(await page.locator('.tempo-point[data-point-index]').count(),0,'Delete cannot apply a draft index to the committed map');
  const previewBox=await page.locator('.tempo-point.preview[data-preview-index="1"]').boundingBox(),draftPoint={x:previewBox.x+previewBox.width/2,y:previewBox.y+previewBox.height/2};
  await page.mouse.move(draftPoint.x,draftPoint.y);await page.mouse.down();await page.mouse.move(draftPoint.x+35,draftPoint.y-12,{steps:3});await page.mouse.up();
  assert.equal(await undoLabel(),draftUndo);assert.deepEqual(await save(),draftBase,'dragging a draft point is blocked');
  const laneBox=await q('rhythm-tempo-graph').boundingBox();
  await page.keyboard.down('Alt');await page.mouse.click(laneBox.x+laneBox.width*.7,laneBox.y+laneBox.height/2);await page.keyboard.up('Alt');
  assert.equal(await undoLabel(),draftUndo);assert.deepEqual(await save(),draftBase,'Alt+click cannot edit a pending draft');
  await q('rhythm-points-apply').click();assert.equal((await save()).music.tempoMap.points.length,3);
  await q('rhythm-tempo-lane-toggle').uncheck();await load(table);

  // R-026: playhead read-out inside the ramp (t = ln 2 s is where BPM = 60·√2 for this map).
  await seek(Math.log(2));assert.equal(await q('rhythm-tempo-playhead').textContent(),'Playhead ♩ ≈ 84.85');
  await seek(10);assert.equal(await q('rhythm-tempo-playhead').textContent(),'Playhead ♩ = 120');

  // Tempo lane: off by default; on, it grows the bar and draws one point per knot in view.
  assert.equal(await q('rhythm-tempo-lane').isHidden(),true);
  const before=(await q('rhythm-rail-body').boundingBox()).height;
  await q('rhythm-tempo-lane-toggle').check();
  assert.ok((await q('rhythm-rail-body').boundingBox()).height>=before);
  assert.equal(await page.locator('.tempo-point').count(),2);assert.ok(await page.locator('.tempo-interp').count()>=1);
  assert.deepEqual(await save(),table,'showing the lane changes nothing');
  // R-027: lane x(t) equals canvas x(t) within 1 px after seek, zoom, pan and the tuning rail toggling.
  await q('view-start').fill('0');await q('view-end').fill('8');await q('view-end').press('Enter');
  for(const step of [async()=>{},async()=>q('time-in').click(),async()=>{await q('view-start').fill('0.75');await q('view-end').fill('3.25');await q('view-end').press('Enter');},
   async()=>{await q('canvas').focus();await page.keyboard.press('t');},async()=>page.setViewportSize({width:1100,height:880})]){
   await step();
   const [a0,b0]=(await q('time-range').textContent()).replace(' s','').split('–').map(Number);await seek((a0+b0)/2);
   const [c,l]=await playheadXs();assert.ok(c!==null&&l!==null&&Math.abs(c-l)<=1,'lane '+l+' vs canvas '+c);
  }
  await page.setViewportSize({width:1280,height:900});await q('canvas').focus();await page.keyboard.press('t');
  await q('fit-time').click();
  // The second knot sits at t = 2 ln 2 s (linear BPM 60→120 over 2 beats).
  await seek(2*Math.log(2));
  assert.ok(Math.abs((await pointCenter(1)).x-await laneX())<=1.5,'knot drawn at its mapped time');

  // R-028: a drag previews with the pre-gesture map; Escape cancels with no history.
  const undoBefore=await undoLabel();let c=await pointCenter(1);
  await page.mouse.move(c.x,c.y);await page.mouse.down();await page.mouse.move(c.x+40,c.y-12,{steps:4});
  assert.match(await q('rhythm-lane-note').textContent(),/Escape cancels/);assert.equal(await page.locator('.tempo-candidate').count(),1);
  assert.notEqual(await row(1,'beat').inputValue(),'2','the table shows the candidate');
  await page.keyboard.press('Escape');await page.mouse.up();
  assert.equal(await undoLabel(),undoBefore);assert.deepEqual(await save(),table);assert.equal(await row(1,'beat').inputValue(),'2');
  assert.equal(await q('rhythm-panel').getAttribute('data-expanded'),'true','Escape cancelled the drag, not the bar');
  // A completed drag is one undo entry with rationalised exact values (1/48 beat, 0.01 BPM).
  c=await pointCenter(1);
  await page.mouse.move(c.x,c.y);await page.mouse.down();await page.mouse.move(c.x+40,c.y-12,{steps:4});await page.mouse.up();
  assert.equal(await undoLabel(),'Undo: Move tempo point');
  const dragged=await save(),moved=dragged.music.tempoMap.points[1];
  assert.match(moved.beat,/^\d+\/(1|2|3|4|6|8|12|16|24|48)$/);assert.match(moved.bpm,/^\d+\/(1|2|4|5|10|20|25|50|100)$/);
  assert.deepEqual(dragged.music.tempoMap.points[0],table.music.tempoMap.points[0],'the untouched point is byte-identical');
  assert.ok(Number(moved.beat.split('/')[0])/Number(moved.beat.split('/')[1])>2&&Number(moved.bpm.split('/')[0])/Number(moved.bpm.split('/')[1])>120);
  // The same coordinates typed into the table commit the identical map.
  const shown=[await row(1,'beat').inputValue(),await row(1,'bpm').inputValue()];
  await q('undo').click();await row(1,'beat').fill(shown[0]);await row(1,'bpm').fill(shown[1]);await q('rhythm-points-apply').click();
  assert.deepEqual((await save()).music.tempoMap,dragged.music.tempoMap);
  // Alt+click the lane adds a point; Delete on a focused point removes it; the first point stays.
  const lane=await q('rhythm-tempo-graph').boundingBox(),p1=await pointCenter(1);
  await page.keyboard.down('Alt');await page.mouse.click((lane.x+p1.x)/2+20,lane.y+lane.height/2);await page.keyboard.up('Alt');
  assert.equal(await undoLabel(),'Undo: Add tempo point');assert.equal((await save()).music.tempoMap.points.length,3);
  await point(1).focus();await page.keyboard.press('Delete');
  assert.equal(await undoLabel(),'Undo: Delete tempo point');assert.deepEqual((await save()).music.tempoMap,dragged.music.tempoMap);
  await point(0).focus();await page.keyboard.press('Delete');
  assert.match(await q('rhythm-tempo-message').textContent(),/first tempo point anchors/);assert.equal(await undoLabel(),'Undo: Delete tempo point');
  assert.equal((await save()).music.events.length,2,'Delete on a tempo point never deletes notes');
  // Enter on a point focuses its table row.
  await point(1).focus();await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(()=>document.activeElement.closest('[data-point-row]')?.dataset.pointRow),'1');

  // Stale draft: an undo discards it and says so.
  await row(1,'bpm').fill('99');await q('canvas').focus();await page.keyboard.press('Control+z');
  assert.match(await q('rhythm-tempo-message').textContent(),/point draft was reset/);
  assert.notEqual(await row(1,'bpm').inputValue(),'99');
  // PR #23 review: while a table draft is shown, lane points are a preview and cannot be edited.
  const beforeDraft=await save();
  await row(1,'bpm').fill('77');
  assert.ok(await page.locator('.tempo-point.preview').count()>0);assert.equal(await page.locator('.tempo-point[data-point-index]').count(),0);
  {const b=await page.locator('.tempo-point.preview').last().boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+30,b.y-10,{steps:3});await page.mouse.up();}
  assert.match(await q('rhythm-tempo-message').textContent(),/Apply or revert the point draft/);assert.deepEqual(await save(),beforeDraft);
  assert.match(await q('rhythm-lane-note').textContent(),/Showing the point draft/);
  await q('rhythm-points-revert').click();assert.ok(await page.locator('.tempo-point[data-point-index]').count()>0);
  // At 1024 px the selected Metronome panel fits inside the rail.
  await page.setViewportSize({width:1024,height:768});
  await page.locator('[data-rhythm-section=metronome]').click();
  {const rail=await q('rhythm-panel').boundingBox(),end=await q('rhythm-section-metronome').boundingBox();assert.ok(end.x+end.width<=rail.x+rail.width+1,'Metronome inside the bar');}
  await page.setViewportSize({width:1280,height:900});
  await page.locator('[data-rhythm-section=tempo]').click();
  // Origin editing goes through the same field for both editors.
  await q('rhythm-tempo-origin').fill('-0.5');await q('rhythm-points-apply').click();
  assert.equal((await save()).music.tempoMap.startSeconds,'-1/2');
  assert.match(await q('rhythm-tempo-mode').textContent(),/Variable tempo/);

  // Limits: past the table size the map is edited as exact text.
  const rows=Array.from({length:65},(_,i)=>i+' '+(60+i)+' step').join('\n');
  await q('rhythm-tempo-points').fill(rows);await q('rhythm-map-apply').click();
  assert.equal(await q('rhythm-tempo-table').isHidden(),true);assert.match(await q('rhythm-points-limit').textContent(),/65 points/);
  assert.ok(await page.locator('.tempo-point').count()<=65);
  for(const id of ['rhythm-points-apply','rhythm-points-revert','rhythm-point-add'])assert.equal(await q(id).isDisabled(),true,id+' is off for oversized maps');
  // PR #23 review: a fresh workstation loading an oversized map keeps no stale one-point candidate.
  const big=await save();
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
  await openRhythmRail(page);await page.locator('[data-rhythm-section="tempo"]').click();
  await load(big);
  assert.equal(await q('rhythm-tempo-table').isHidden(),true);assert.equal(await q('rhythm-points-apply').isDisabled(),true);
  await q('rhythm-points-apply').evaluate(b=>{b.disabled=false;b.click();});
  assert.deepEqual(await save(),big,'Apply points cannot replace an oversized map');
  await q('rhythm-tempo-lane-toggle').check();

  // Reload keeps the map and the table reads it back.
  await load(dragged);
  assert.equal(await row(1,'beat').inputValue(),shown[0]);assert.equal(await row(1,'bpm').inputValue(),shown[1]);
  assert.equal(await q('rhythm-points-apply').isDisabled(),true);

  // Phone: the lane stays inside the bottom sheet without page overflow.
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const g=await q('rhythm-tempo-graph').boundingBox();assert.ok(g&&g.width>200&&g.x>=0&&g.x+g.width<=391);
  assert.deepEqual(errors,[]);
  console.log('Rhythm tempo passed: point table, exact-text equality, preview/revert, playhead tempo, lane alignment, drag/cancel, add/delete, stale draft, origin, limits, reload, phone');
 }finally{await page.close();}
}
