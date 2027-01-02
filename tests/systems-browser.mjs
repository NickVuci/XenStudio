import assert from 'node:assert/strict';
import {openTuningMore,pickTuning} from './reveal-helper.mjs';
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
    ['undo','redo','loop','stop','play','pause','draw-tool','erase']);
   assert.ok(await footer.evaluate(f=>{
    const r=f.getBoundingClientRect(),buttons=[...f.querySelectorAll('button:not(:disabled:is(#play,#pause))')].map(b=>b.getBoundingClientRect());
    return r.bottom<=innerHeight&&r.top>=document.getElementById('systems').getBoundingClientRect().bottom-1
      &&buttons.every(b=>b.width>0&&b.left>=0&&b.right<=innerWidth&&Math.abs(b.top-buttons[0].top)<1);
   }),'all the controls fit below the lanes on one line');
   assert.deepEqual(await q('#play-options button').evaluateAll(bs=>bs.map(b=>b.id)),['metronome','mic']);
   const [bar1,tabs]=[await q('#play-bar').boundingBox(),await q('#menu-tabs').boundingBox()];assert.ok(bar1.y+bar1.height<=tabs.y+1,'playback is over the tabs');
   const [minus,bar,plus]=await Promise.all(['#time-out','#time-navigator','#time-in'].map(id=>q(id).boundingBox()));
   assert.ok(minus.x+minus.width<=bar.x&&bar.x+bar.width<=plus.x);
  }
  await checkLanes();
  // One space under the tabs holds the tracks, the tunings and rhythms, or commands. It is as high for each, and pressing the open tab closes it.
  const space=q('.mixer-row'),high=async()=>(await q('#canvas').boundingBox()).height,tab=name=>q('#menu-tabs').getByRole('tab',{name,exact:true});
  await tab('Tracks').click();assert.ok(await q('#track-strip').isVisible()&&await q('#quick-track').isVisible());const open=await high(),{height}=await space.boundingBox();
  await tab('Tuning & rhythm').click();assert.ok(await q('#track-strip').isHidden());for(const id of ['#add-tuning','#add-rhythm'])assert.ok(await q(id).isVisible());
  for(const name of ['Sound','File','Edit','View','More']){await tab(name).click();assert.equal((await space.boundingBox()).height,height,name);assert.equal(await high(),open,name);}
  await tab('More').click();assert.equal(await q('#more-menu').isVisible(),false);await page.waitForTimeout(100);assert.ok(await high()>=open+height-8);await tab('Tracks').click();await page.waitForTimeout(100);assert.equal(await high(),open);
  const row=(await q('#pitch-stack').boundingBox()).height;
  for(const n of [22,31])await pickTuning(page,'Equal',n+' equal',{add:true,done:true});
  for(const n of [4,3]){await q('#add-rhythm').click();await q('[data-beats="'+n+'"]').click();}
  assert.deepEqual(await q('#pitch-list .system-tag').allTextContents(),['22edo','31edo']);
  assert.deepEqual(await q('#beat-list .system-tag').allTextContents(),['4/4','3/4']);
  assert.ok(await q('.tonal-guide').count()>128);
  assert.ok(await q('.rhythm-guide').count()>0);
  await q('#pitch-list .system-tag').last().click();
  // The tuning panel is the phone's, beside the notes: nothing is under it, and it stays open while notes are drawn.
  const panel=q('#tuning-panel');
  assert.equal(await panel.locator('[aria-label="Number of steps"]').inputValue(),'31');
  const [side,plot]=[await panel.boundingBox(),await q('#plot-shell').boundingBox()];
  assert.ok(side.x+side.width<=plot.x&&Math.abs(side.y+side.height-plot.y-plot.height)<2,JSON.stringify([side,plot]));
  await page.mouse.click(plot.x+plot.width*.6,plot.y+plot.height*.5);assert.equal(await panel.count(),1);
  if(await q('.event').count())await q('#undo').click();
  await q('#beat-list .system-tag').first().click();
  assert.equal(await panel.count(),0);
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
  await pickTuning(page,'Just','7-limit',{add:true});await pickTuning(page,'MOS','More notes',{add:true});
  await pickTuning(page,'Tempered','Meantone',{add:true});
  const savedChain=async()=>{
   const download=page.waitForEvent('download');
   await q('#save').click();
   const doc=JSON.parse(await readFile(await (await download).path(),'utf8'));
   return doc.pitchContext.references.find(r=>r.id==='temperament-2').source.construction;
  };
  const type=async(label,text)=>{const f=panel.getByLabel(label,{exact:true});await f.fill(text);await f.press('Enter');await page.waitForTimeout(50);};
  const original=await savedChain();
  assert.deepEqual(original.mapping.rows,[['1','1','0','-3'],['0','1','4','10']]);
  await openTuningMore(page);await type('Notes','13');await type('Below the root','4');
  assert.deepEqual(await savedChain(),{...original,count:13,down:4});
  await type('Exact generator','7\\12');
  assert.equal((await savedChain()).mapping,null);
  // What was just added and then changed is what the next tap changes, too.
  await pickTuning(page,'Tempered','Orwell');assert.equal(await q('#pitch-list .system-tag').count(),5);
  await panel.getByRole('button',{name:'Done'}).click();
  assert.equal(await q('#pitch-list .system-tag').count(),5);
  assert.equal((await q('#pitch-stack').boundingBox()).height,row);
  assert.ok(row<=46);
  assert.equal(await q('#pitch-list .system-tag').first().evaluate(e=>getComputedStyle(e).writingMode),'horizontal-tb');
  await page.setViewportSize({width:844,height:390});
  await checkLanes();
  const add=await q('#systems').boundingBox();
  assert.ok(add.y+add.height<=390,'landscape rhythm control stays in view');
  await q("#beat-list .system-tag").first().click();
  const apply=await q("#simple-rhythm .instrument-primary").boundingBox();
  assert.ok(apply.y>0&&apply.y+apply.height<=add.y,"rhythm form fits above the row");
  await q("#simple-rhythm .lane-title button").click();
  // The phone layout has a check of its own in phone-browser.mjs; its panels hold the same editors.
  await page.setViewportSize({width:390,height:844});
  await q('[aria-controls=more-menu]').click();
  await q('#recovery-menu > summary').click();
  assert.ok(await q('#recovery-message').isVisible());
  const recovery=await q('#recovery-menu .menu-body').boundingBox();
  assert.ok(recovery.x>=0&&recovery.x+recovery.width<=390);
  await q('[aria-controls=more-menu]').click();
  await q('#beat-list .system-tag').first().click();
  await q('#pitch-list .system-tag').first().click();
  await openTuningMore(page);assert.ok(await panel.getByLabel('Root frequency in Hz').isVisible());
  assert.ok(await q('#rhythm-rail-body').isHidden());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
}
