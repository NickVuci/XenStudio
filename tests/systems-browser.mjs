import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export async function verifySystems(browser,url){

 const page=await browser.newPage({viewport:{width:1360,height:840}});
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 const q=selector=>page.locator(selector);
 try{
  await page.goto(url);
  await q('#status').filter({hasText:'Ready.'}).waitFor();
  assert.ok(await q('#selection-menu').isHidden());
  assert.ok(await q('#master-volume').isHidden());
  await q('[aria-controls=sound-menu]').click();
  assert.ok(await q('#master-volume').isVisible());
  await q('[aria-controls=more-menu]').click();
  await q('#audio-sync summary').click();
  assert.ok(await q('#sync-delay').isVisible());
  await q('[aria-controls=view-menu]').click();
  assert.ok(await q('#master-volume').isHidden());
  assert.ok(await q('#seek').isVisible());
  await q('#reset-camera').click();
  async function checkLanes(){
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
   const footer=q('.roll-controls');
   assert.equal(await q('[data-tool=pan]').count(),0);
   assert.deepEqual(await footer.locator('button').evaluateAll(bs=>bs.map(b=>b.id||b.dataset.tool)),
    ['undo','redo','stop','play','pause','draw-tool','erase','curve-tool']);
   assert.ok(await q('#curve-tool').isHidden(),'for phones only');
   assert.ok(await footer.evaluate(f=>{
    const r=f.getBoundingClientRect(),buttons=[...f.querySelectorAll('button:not(:disabled:is(#play,#pause),#curve-tool)')].map(b=>b.getBoundingClientRect());
    return r.bottom<=innerHeight&&r.top>=document.getElementById('systems').getBoundingClientRect().bottom-1
      &&buttons.every(b=>b.width>0&&b.left>=0&&b.right<=innerWidth&&Math.abs(b.top-buttons[0].top)<1);
   }),'all the controls fit below the lanes on one line');
   assert.deepEqual(await q('#play-options button').evaluateAll(bs=>bs.map(b=>b.id)),['metronome','loop','mic']);
   for(const [parent,id] of [['#pitch-stack','add-tuning'],['#systems','add-rhythm']]){
    const box=await q('#'+id).boundingBox();
    assert.equal(box.width,box.height);
    assert.ok(box.width<=34);
    assert.equal(await q(parent+' button').filter({hasText:/^(Pitch|Rhythm)$/}).count(),0);
   }
   const [minus,bar,plus]=await Promise.all(['#time-out','#time-navigator','#time-in'].map(id=>q(id).boundingBox()));
   assert.ok(minus.x+minus.width<=bar.x&&bar.x+bar.width<=plus.x);
  }
  await checkLanes();
  const row=(await q('#pitch-stack').boundingBox()).height;
  for(const [kind,key,n] of [['pitch','div',22],['pitch','div',31],['beat','beats',4],['beat','beats',3]]){
   await q('[popovertarget="new-'+kind+'"]').click();
   await q('[data-'+key+'="'+n+'"]').click();
  }
  assert.deepEqual(await q('#pitch-list .system-tag').allTextContents(),['22edo','31edo']);
  assert.deepEqual(await q('#beat-list .system-tag').allTextContents(),['4/4','3/4']);
  assert.ok(await q('.tonal-guide').count()>128);
  assert.ok(await q('.rhythm-guide').count()>0);
  await q('#pitch-list .system-tag').last().click();
  async function checkTuning(){
   assert.ok(await q('#reference-editor').isVisible());
   assert.deepEqual(await q('#reference-editor [name]').evaluateAll(fields=>fields.slice(0,2).map(f=>f.name)),['rootHz','period']);
  }
  await checkTuning();
  assert.equal(await q('#reference-editor [name=divisions]').inputValue(),'31');
  await q('#beat-list .system-tag').first().click();
  assert.ok(await q('#tuning-rail-panel').isHidden());
  assert.ok(await q('#simple-rhythm').isVisible());
  assert.equal(await q('#simple-rhythm [name=count]').inputValue(),'4');
  assert.ok(await q('.rhythm-sections').isHidden());
  await q('#beat-list .system-tag').last().click();
  assert.equal(await q('#beat-list .system-tag').last().getAttribute('aria-expanded'),'true');
  assert.equal(await q('#simple-rhythm [name=count]').inputValue(),'3');
  await q('#simple-rhythm .lane-actions button').first().click();
  assert.ok(await q('.rhythm-sections').isVisible());
  await q('#focus-canvas').click();
  const controls=await q('.roll-controls').boundingBox();
  assert.ok(controls&&controls.height>0);
  assert.equal(controls.y+controls.height,840);
  assert.deepEqual(await q('#canvas').boundingBox(),{x:0,y:0,width:1360,height:controls.y});
  for(const id of ['commands','pitch-stack','systems','rhythm-panel'])assert.ok(await q('#'+id).isHidden());
  await q('#draw-tool').click();await q('[data-tool=curve]').click();
  assert.equal(await q('[data-tool=curve]').getAttribute('aria-pressed'),'true');
  await q('#exit-focus').click();
  await q('#beat-list .system-tag').last().click();
  assert.ok(await q('#rhythm-rail-body').isHidden());
  for(let i=0;i<4;i++)await q('#undo').click();
  assert.equal(await q('.system-tag').count(),0);
  for(let i=0;i<4;i++)await q('#redo').click();
  assert.ok(await q('.tonal-guide').count()>128);
  assert.ok(await q('.rhythm-guide').count()>0);
  const first=(kind,action)=>q('#'+kind+'-list [data-action='+action+']').first();
  for(const kind of ['pitch','beat']){
   const lock=first(kind,'snap'),show=first(kind,'show');
   const before=await lock.getAttribute('aria-pressed');
   await show.click();
   assert.equal(await show.getAttribute('aria-pressed'),'false');
   assert.equal(await lock.getAttribute('aria-pressed'),before);
   await lock.click();
   assert.notEqual(await lock.getAttribute('aria-pressed'),before);
   assert.equal(await show.getAttribute('aria-pressed'),'false');
   await show.click();
  }
  for(const type of ['just','mos','temperament']){
   await q('[popovertarget=new-pitch]').click();
   await q('[data-family='+type+']').click();
   await checkTuning();
   await q('#reference-editor .instrument-primary').click();
   await checkTuning();
   assert.equal(await q('#reference-editor output').textContent(),'');
   if(type==='temperament'){
    const savedChain=async()=>{
     const download=page.waitForEvent('download');
     await q('#save').click();
     const doc=JSON.parse(await readFile(await (await download).path(),'utf8'));
     return doc.pitchContext.references.find(r=>r.id==='temperament-1').source.construction;
    };
    const original=await savedChain();
    assert.deepEqual(original.mapping.rows,[['1','1','0'],['0','1','4']]);
    await q('#reference-editor [name=count]').fill('13');
    await q('#reference-editor [name=down]').fill('4');
    await q('#reference-editor .instrument-primary').click();
    assert.deepEqual(await savedChain(),{...original,count:13,down:4});
    await q('#reference-editor [name=generator]').fill('7\\12');
    await q('#reference-editor .instrument-primary').click();
    assert.equal((await savedChain()).mapping,null);
   }
   await q('#tuning-rail-close').click();
  }
  assert.equal(await q('#pitch-list .system-tag').count(),5);
  assert.equal((await q('#pitch-stack').boundingBox()).height,row);
  assert.ok(row<=44);
  assert.equal(await q('#pitch-list .system-tag').first().evaluate(e=>getComputedStyle(e).writingMode),'horizontal-tb');
  await page.setViewportSize({width:844,height:390});
  await checkLanes();
  const add=await q('#add-rhythm').boundingBox();
  assert.ok(add.y+add.height<=390,'landscape rhythm control stays in view');
  await q("#beat-list .system-tag").first().click();
  const apply=await q("#simple-rhythm .instrument-primary").boundingBox();
  assert.ok(apply.y>0&&apply.y+apply.height<=add.y,"rhythm form fits above the lane");
  await q("#simple-rhythm .lane-title button").click();
  // The phone layout has a check of its own in phone-browser.mjs; its panels hold the same editors.
  await page.setViewportSize({width:390,height:844});
  await q('[aria-controls=more-menu]').click();
  await q('#recovery-menu > summary').click();
  assert.ok(await q('#recovery-message').isVisible());
  const panel=await q('#recovery-menu .menu-body').boundingBox();
  assert.ok(panel.x>=0&&panel.x+panel.width<=390);
  await q('[aria-controls=more-menu]').click();
  await q('#beat-list .system-tag').first().click();
  await q('#pitch-list .system-tag').first().click();
  assert.equal(await q('#phone-card h2').textContent(),'Tuning');
  await q('#phone-card .card-more').click();
  assert.ok(await q('#tuning-rail-panel').isVisible()&&await q('#phone-card').count()===0);
  assert.ok(await q('#rhythm-rail-body').isHidden());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
}
