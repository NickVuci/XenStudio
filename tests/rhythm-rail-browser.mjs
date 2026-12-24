import {openMenu} from './reveal-helper.mjs';
// B.07.2 rhythm rail below the piano roll: collapsed by default, view-only
// layout, quick tempo/metre/subdivision through the single commit path,
// independent session functions, keyboard, confirmation and narrow layouts.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {openLaneExact,openRhythmRail} from './rhythm-rail-helpers.mjs';
// Every element ID of the former Rhythm and timing panel (B07-D15), less the
// four controls the lanes design retired as duplicates (B.07.7, decision D5):
// divisions, grid-apply and pulses (Main grid by counts) and grid-remove.
const RHYTHM_IDS=['anchor-state','beats','bpm','click','click-end','click-only','coincidence','density','grid-id','grid-upsert','groups','level-add','level-id',
 'map-apply','map-reset','new-anchor','origin','panel','parent','period','quantize','refinement','seconds','show','snap','state','subweights','targets','tempo-apply','tempo-origin','tempo-points','weights'];
export async function verifyRhythmRail(browser,url){
 const page=await browser.newPage({viewport:{width:1280,height:850},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id);
 async function save(){const d=page.waitForEvent('download');await openMenu(page);await q('save').click();return readFile(await (await d).path(),'utf8');}
 // Everything a layout change must leave alone (R-011).
 const observe=()=>page.evaluate(()=>{const v=id=>document.getElementById(id);
  return {undo:v('undo').getAttribute('aria-label'),redo:v('redo').getAttribute('aria-label'),dirty:v('document-state').textContent,selection:v('selection').textContent,
   seek:v('seek').value,view:['view-start','view-end','view-low','view-high'].map(id=>v(id).value),action:v('edit-action').textContent};});
 const geometry=()=>page.evaluate(()=>{const r=id=>document.getElementById(id).getBoundingClientRect();
  return {rail:r(document.getElementById('rhythm-panel').dataset.expanded==='true'?'rhythm-panel':'systems'),plot:r('plot-shell'),canvas:r('canvas'),layout:document.querySelector('.canvas-layout').getBoundingClientRect(),overflow:document.documentElement.scrollWidth>innerWidth,vh:innerHeight};});
 try{
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
  // R-015: all former IDs exist exactly once.
  for(const id of RHYTHM_IDS)assert.equal(await page.locator('[id="rhythm-'+id+'"]').count(),1,'rhythm-'+id);
  // R-011: collapsed below the plot, spanning the editor; the old Properties disclosure is gone.
  assert.equal(await q('rhythm-panel').getAttribute('data-expanded'),'false');assert.equal(await q('rhythm-rail-body').isHidden(),true);
  assert.equal(await page.locator('#selection-menu #rhythm-panel').count(),0);
  async function assertSection(active){
   for(const name of ['references','tempo','editing','metronome']){
    assert.equal(await q('rhythm-section-'+name).isVisible(),name===active,name+' visibility');
    assert.equal(await page.locator('[data-rhythm-section="'+name+'"]').getAttribute('aria-current'),String(name===active));
   }
  }
  let g=await geometry();
  assert.ok(g.rail.top>=g.plot.bottom-1&&Math.abs(g.rail.left-g.layout.left)<=1&&Math.abs(g.rail.right-g.layout.right)<=1,'rail docked below the plot');
  assert.ok(g.rail.height<=48,'collapsed header height '+g.rail.height);
  assert.equal(await q('rhythm-rail-summary').textContent(),'Free time');
  for(const id of ['rhythm-show','rhythm-snap','rhythm-click'])assert.equal(await q(id).isDisabled(),true,id+' needs a reference');
  // R-019: first metre in a project without a tempo map is one undoable edit.
  await openRhythmRail(page);
  await q('rhythm-metre').selectOption('4/4');
  assert.equal(await q('undo').getAttribute('aria-label'),'Undo: Set main grid');
  assert.equal(await q('rhythm-rail-summary').textContent(),'4/4 · ♩ = 120');
  assert.equal(await q('rhythm-show').isChecked(),true);assert.equal(await q('rhythm-snap').isChecked(),true);assert.equal(await q('rhythm-click').isChecked(),false);
  assert.ok(await page.locator('.rhythm-guide').count()>0,'a chosen metre is visible');
  const first=JSON.parse(await save());assert.equal(first.music.tempoMap.points[0].bpm,'120/1');assert.deepEqual(first.rhythm.grids.map(e=>e.id),['main']);
  await q('undo').click();assert.equal(await q('rhythm-state').textContent(),'Free time · no tempo map');assert.equal(await q('undo').isDisabled(),true);
  await q('redo').click();
  await q('rhythm-subdivision').selectOption('3');assert.equal(await q('rhythm-rail-summary').textContent(),'4/4 ÷3 · ♩ = 120');
  // Independent functions (session view state): guides off leaves snap on.
  await q('rhythm-show').uncheck();assert.equal(await page.locator('.rhythm-guide').count(),0);assert.equal(await q('rhythm-snap').isChecked(),true);await q('rhythm-show').check();
  // R-017: exact quick tempo; invalid draft kept and project untouched.
  await q('rhythm-bpm').fill('120.5');await q('rhythm-bpm').press('Enter');
  assert.equal(JSON.parse(await save()).music.tempoMap.points[0].bpm,'241/2');assert.equal(await q('rhythm-state').textContent(),'Tempo: 120.5 BPM · 1 grid');
  const exact=await save(),before=await observe();
  await q('rhythm-bpm').fill('12o');await q('rhythm-bpm').press('Enter');
  assert.equal(await q('rhythm-bpm').getAttribute('aria-invalid'),'true');assert.match(await q('rhythm-message').textContent(),/positive number/);
  assert.equal(await q('rhythm-bpm').inputValue(),'12o','invalid draft is kept');assert.equal(await save(),exact);assert.deepEqual(await observe(),before);
  await q('rhythm-bpm').press('Escape');assert.equal(await q('rhythm-bpm').inputValue(),'120.5');assert.equal(await q('rhythm-bpm').getAttribute('aria-invalid'),null);
  // R-011/R-012: toggling and resizing are view-only; switching between rails keep a usable canvas.
  const project=await save(),state=await observe();
  for(let i=0;i<5;i++){await q('rhythm-rail-close').click();await openRhythmRail(page);}
  await q('add-tuning').click();await q('pitch-settings').click();assert.equal(await q('rhythm-rail-body').isHidden(),true);
  await openRhythmRail(page);assert.equal(await q('tuning-rail-panel').isHidden(),true);
  await assertSection('references');
  for(const name of ['tempo','editing','metronome','references']){
   await page.locator('[data-rhythm-section="'+name+'"]').click();await assertSection(name);
  }
  assert.equal(await q('rhythm-panel').getAttribute('data-expanded'),'true');
  g=await geometry();assert.ok(g.canvas.height>=Math.max(240,.4*g.vh)-1,'canvas keeps '+g.canvas.height);assert.ok(!g.overflow);
  const handle=q('rhythm-rail-resize');await handle.focus();
  const h0=Number(await handle.getAttribute('aria-valuenow'));await page.keyboard.press('ArrowUp');assert.equal(Number(await handle.getAttribute('aria-valuenow')),h0+16);
  await page.keyboard.press('End');assert.equal(Number(await handle.getAttribute('aria-valuenow')),Number(await handle.getAttribute('aria-valuemax')));
  g=await geometry();assert.ok(g.canvas.height>=Math.max(240,.4*g.vh)-1,'canvas keeps minimum at maximum rail height');
  await page.keyboard.press('Home');assert.equal(Number(await handle.getAttribute('aria-valuenow')),140);
  const box=await handle.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+3);await page.mouse.down();await page.mouse.move(box.x+box.width/2,box.y-60,{steps:4});await page.mouse.up();
  assert.ok(Number(await handle.getAttribute('aria-valuenow'))>=190,'pointer resize');
  assert.deepEqual(await observe(),state);assert.equal(await save(),project);
  // R-013: section keyboard navigation, Escape collapses and restores focus, R toggles from the canvas only.
  await page.locator('[data-rhythm-section=references]').focus();await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.rhythmSection),'tempo');assert.equal(await page.locator('[data-rhythm-section=tempo]').getAttribute('aria-current'),'true');
  await assertSection('tempo');
  await page.keyboard.press('Escape');assert.equal(await q('rhythm-panel').getAttribute('data-expanded'),'false');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'add-rhythm');
  await q('canvas').focus();await page.keyboard.press('r');assert.equal(await q('rhythm-panel').getAttribute('data-expanded'),'true');
  await page.locator('[data-rhythm-section=references]').click();
  await openLaneExact(page);await q('rhythm-grid-id').focus();await page.keyboard.type('r');assert.equal(await q('rhythm-panel').getAttribute('data-expanded'),'true','R in a field is text');
  await q('canvas').focus();await page.keyboard.press('r');assert.equal(await q('rhythm-panel').getAttribute('data-expanded'),'false');
  // R-014: a layout change during a canvas drag aborts the gesture without a commit.
  const undoBefore=await q('undo').getAttribute('aria-label'),c=await q('canvas').boundingBox();
  await page.locator('#draw-tool').click();await page.locator('[data-tool=note]').click();await page.mouse.move(c.x+c.width*.3,c.y+c.height*.5);await page.mouse.down();await page.mouse.move(c.x+c.width*.5,c.y+c.height*.5,{steps:5});
  await page.keyboard.press('r');await page.mouse.move(c.x+c.width*.6,c.y+c.height*.5);await page.mouse.up();
  assert.equal(await q('undo').getAttribute('aria-label'),undoBefore);assert.equal(JSON.parse(await save()).music.events.length,0);
  // R-017/B07-D21: replacing a variable map needs confirmation; cancel keeps it.
  await page.locator('[data-rhythm-section=tempo]').click();
  await q('rhythm-tempo-points').fill('0 60 linear-bpm\n4 120 step');await q('rhythm-map-apply').click();
  assert.equal(await q('rhythm-bpm').inputValue(),'');assert.equal(await q('rhythm-rail-summary').textContent(),'4/4 ÷3 · Variable tempo');
  const variable=await save();
  await q('rhythm-bpm').fill('100');await q('rhythm-tempo-apply').click();
  assert.equal(await q('rhythm-confirm').isVisible(),true);assert.match(await q('rhythm-confirm-text').textContent(),/2-point tempo map with ♩ = 100/);
  await q('rhythm-confirm-cancel').click();assert.equal(await q('rhythm-confirm').isHidden(),true);assert.equal(await save(),variable);
  await q('rhythm-bpm').fill('100');await q('rhythm-bpm').press('Enter');await q('rhythm-confirm-apply').click();
  assert.equal(JSON.parse(await save()).music.tempoMap.points.length,1);assert.equal(await q('undo').getAttribute('aria-label'),'Undo: Set constant tempo');
  // R-018: a named grid survives metre changes; a custom main asks first.
  assert.equal(await q('rhythm-panel').getAttribute('data-expanded'),'true','R during the drag opened the rail');
  await page.locator('[data-rhythm-section=references]').click();await openLaneExact(page);
  for(const [id,v] of [['grid-id','extra'],['period','2'],['origin','1/3'],['weights','1,1,1'],['groups',''],['subweights','']])await q('rhythm-'+id).fill(v);
  await q('rhythm-grid-upsert').click();const withExtra=JSON.parse(await save());
  await q('rhythm-metre').selectOption('7/8');const seven=JSON.parse(await save());
  assert.deepEqual(seven.rhythm.grids.find(e=>e.id==='extra'),withExtra.rhythm.grids.find(e=>e.id==='extra'));
  assert.equal(seven.rhythm.grids.find(e=>e.id==='main').grid.period,'7/2');assert.deepEqual(seven.music,withExtra.music);
  for(const [id,v] of [['grid-id','main'],['period','3'],['origin','0'],['weights','2,1'],['groups',''],['subweights','']])await q('rhythm-'+id).fill(v);
  await q('rhythm-grid-upsert').click();assert.equal(await q('rhythm-metre').inputValue(),'custom');assert.equal(await q('rhythm-subdivision').isDisabled(),true);
  const custom=await save();await q('rhythm-metre').selectOption('3/4');
  assert.match(await q('rhythm-confirm-text').textContent(),/custom main grid \(levels cycle, pulse\)/);
  await q('rhythm-confirm').press('Escape');assert.equal(await save(),custom);
  // Free time turns functions off without deleting references.
  await q('rhythm-metre').selectOption('free');
  for(const id of ['rhythm-show','rhythm-snap','rhythm-click'])assert.equal(await q(id).isChecked(),false);
  assert.equal(await save(),custom);assert.match(await q('rhythm-rail-summary').textContent(),/\(off\)/);
  // Focus mode hides the dock and both rails.
  await q('focus-canvas').click();assert.equal(await q('systems').isHidden(),true);assert.equal(await q('rhythm-panel').isHidden(),true);await page.keyboard.press('Escape');
  // R-012: viewport matrix, switching between rails, no horizontal overflow.
  for(const [w,h] of [[1024,768],[390,844],[844,390]]){
   await page.setViewportSize({width:w,height:h});
   if(await q('rhythm-panel').getAttribute('data-expanded')!=='true')await openRhythmRail(page);
   await page.locator('[data-rhythm-section=metronome]').click();await assertSection('metronome');
   g=await geometry();assert.ok(!g.overflow,'no overflow at '+w+'x'+h);assert.ok(g.rail.height<=h*.7+2||w>600,'sheet limited at '+w+'x'+h);
   assert.equal(await q('add-rhythm').isVisible(),true);
  }
  assert.deepEqual(errors,[]);
  console.log('Rhythm rail passed: docked collapsed default, ID audit, atomic first metre, presets, exact tempo, invalid draft, view-only toggle/resize, keyboard, gesture abort, variable-map confirmation, custom main protection, free time, focus mode, viewport matrix');
 }finally{await page.close();}
}
