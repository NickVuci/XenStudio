// The Studio on a phone (src/phone.mjs, src/phone.css): every control is in reach, panels open as one sheet, and
// nothing hangs over an edge.
import assert from 'node:assert/strict';

const song=JSON.stringify([2,31,'2/1',220,100,[[4,0,0,10,18],[4,0,13,23,0],[4,0,18,28,5],[4,0,0,10,18]]]);

export async function verifyPhone(browser,url){
 for(const [width,height] of [[390,844],[320,640]]){
  const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  const q=id=>page.locator('#'+id),tab=name=>page.locator('[data-sheet-tab='+name+']');
  const canvas=()=>q('canvas').boundingBox();
  try{
   await page.goto(url+'#tonnetz='+encodeURIComponent(song));
   await page.locator('.event').first().waitFor({state:'attached'});
   const fits=async what=>assert.deepEqual(await page.evaluate(()=>[document.documentElement.scrollWidth<=innerWidth,document.documentElement.scrollHeight<=innerHeight]),[true,true],what+' fits '+width);
   await fits('the page');
   const whole=await canvas();
   assert.ok(whole.width>=width-1&&whole.height>height*(height>700?.6:.52),'the roll has the room: '+JSON.stringify(whole));
   // Playback, Draw, Erase and history stay in one bar, inside the screen, tall enough to hit.
   for(const id of ['play','stop','loop','mic','draw-tool','erase','undo','redo']){
    const b=await q(id).boundingBox();
    assert.ok(b&&b.x>=0&&b.x+b.width<=width+.5&&b.height>=44,id+' '+JSON.stringify(b));
   }
   assert.ok(await q('pause').isHidden());
   assert.equal(await page.locator('.bar-number').first().textContent(),'1','the ruler counts bars');
   // A track's name chooses it, and opens its settings once it is chosen.
   const name=page.locator('.track-title');
   // Mute has room for a thumb, and does not choose the track.
   const mute=page.locator('.track-mute').nth(1),target=await mute.boundingBox();
   assert.ok(target.width>=44&&target.height>=44,'mute '+JSON.stringify(target));
   for(const on of ['true','false']){await page.touchscreen.tap(target.x+3,target.y+3);assert.equal(await mute.getAttribute('aria-pressed'),on);}
   assert.equal(await name.nth(0).getAttribute('aria-pressed'),'true');
   await name.nth(1).tap();
   assert.equal(await page.locator('.track-title').nth(1).getAttribute('aria-pressed'),'true');
   assert.ok(await q('track-settings').isHidden());
   await name.nth(1).tap();await q('track-settings').waitFor();
   // Only that track's: another name turns the open sheet to that one.
   const rows=()=>page.locator('.track-row').evaluateAll(r=>r.map(x=>x.dataset.trackId));
   assert.deepEqual(await rows(),['t2']);await name.nth(0).tap();
   assert.ok(await q('track-settings').isVisible());assert.deepEqual(await rows(),['t1']);
   // The tunings are in a row above the notes. A second one fits beside the first, and no step's name runs off the edge.
   const inRow=async()=>{for(const b of await page.locator('#pitch-stack :is(.system-tag,[data-action],#add-tuning)').all()){const r=await b.boundingBox();assert.ok(r.x>=0&&r.x+r.width<=width+.5&&r.y+r.height<=whole.y+1&&r.height>=44,'tuning row '+JSON.stringify(r));}};
   await inRow();await q('add-tuning').tap();await page.locator('[data-div="12"]').tap();await page.locator('.degree-label').filter({hasText:'+1'}).first().waitFor({state:'attached'});
   if(width>=390)await inRow();
   assert.deepEqual(await page.locator('.degree-label').evaluateAll(l=>l.filter(x=>x.getBoundingClientRect().left<x.ownerSVGElement.getBoundingClientRect().left).map(x=>x.textContent)),[]);
   await q('undo').tap();
   // One sheet at a time, with the roll and the bars around it.
   for(const [n,id] of [['tuning','tuning-rail-panel'],['rhythm','rhythm-panel'],['sound','instrument-browse'],['track','tracks-list']]){
    await tab(n).tap();await q(id).waitFor();
    assert.equal(await tab(n).getAttribute('aria-pressed'),'true');
    const open=await page.evaluate(()=>[document.getElementById('tuning-rail').dataset.expanded==='true',document.getElementById('rhythm-panel').dataset.expanded==='true',
     document.getElementById('sound-picker').open,document.getElementById('track-settings').matches(':popover-open')].filter(Boolean).length);
    assert.equal(open,1,n+' is the only sheet');
    const roll=await canvas(),tabs=await q('sheet-tabs').boundingBox(),row=await q('systems').boundingBox(),bar=await page.locator('.roll-controls').boundingBox();
    assert.ok(roll.height>90&&roll.y+roll.height<=tabs.y+1,n+' leaves the notes in view');
    assert.ok(tabs.y<row.y&&row.y+row.height<=bar.y+1&&bar.y+bar.height<=height+.5);
    await fits(n);
   }
   await q('sheet-close').tap();
   assert.ok(await q('sheet-tabs').isHidden());assert.deepEqual(await canvas(),whole);
   // What can be done with a selection takes the place of the rhythm row, and moves nothing.
   await q('draw-tool').tap();await page.locator('[data-tool=select]').tap();
   await q('quick-select').tap();
   for(const id of ['copy-notes','duplicate-notes','quick-delete','deselect']){
    const b=await q(id).boundingBox();assert.ok(b.x>=0&&b.x+b.width<=width+.5,id+' '+JSON.stringify(b));
   }
   const plus=await q('quick-track').boundingBox();assert.ok(plus.y+plus.height<=whole.y,'adding a track stays in its row');
   assert.deepEqual(await canvas(),whole);
   // Five tabs. The commands of the open one lie over the tracks, all in reach, and the notes stay where they are.
   const inside=async(what,el)=>{const b=await el.boundingBox();assert.ok(b&&b.x>=0&&b.x+b.width<=width+.5&&b.y+b.height<=height+.5&&b.height>=44,what+' '+JSON.stringify(b));};
   const count={'sound-menu':3,'file-menu':6,'selection-menu':6,'view-menu':8,'more-menu':5};
   for(const [id,least] of Object.entries(count)){
    const tab=page.locator('[aria-controls='+id+']');await inside(id,tab);await tab.tap();
    const commands=page.locator('#'+id+' > :is(button,label,a):visible, #'+id+' :is(#sound-picker,.menu-set) > summary:visible');
    assert.ok(await commands.count()>=least,id+' has '+await commands.count());
    for(const command of await commands.all()){if(width<390)await command.scrollIntoViewIfNeeded();await inside(id+' '+await command.textContent(),command);}
    assert.deepEqual(await canvas(),whole);
    for(const set of await page.locator('#'+id+' .menu-set').all()){
     await set.locator('summary').tap();const b=await set.locator('.menu-body').boundingBox();
     assert.ok(b.x>=0&&b.x+b.width<=width+.5&&b.y+b.height<=height+.5,id+' settings '+JSON.stringify(b));
     await set.locator('summary').tap();
    }
    await tab.tap();assert.ok(await q('track-strip').isVisible()&&await q(id).isHidden());
   }
   await fits('the menu');
   assert.equal(await page.locator('.app-name').textContent(),'XenStudio');assert.ok(await page.locator('.app-name').isVisible());
   await q('deselect').tap();
   const saved=page.waitForEvent('download');await q('save').tap();await saved;
   // Instrument, under Sound, opens and closes the Sound sheet.
   await page.locator('#sound-picker > summary').tap();await q('instrument-browse').waitFor();
   await page.locator('[data-sheet-tab=sound][aria-pressed=true]').waitFor({timeout:2000});
   await page.locator('#sound-picker > summary').tap();await q('sheet-tabs').waitFor({state:'hidden',timeout:2000});
   // The overview bars are off until asked for, and stay on.
   assert.ok(await q('time-navigator').isHidden());
   await q('view-menu-tab').tap();await q('phone-bars').check();
   assert.ok(await q('time-navigator').isVisible()&&await q('pitch-navigator').isVisible());
   await page.reload();await q('time-navigator').waitFor();
   // A wider window is the desktop again, with nothing left behind.
   await page.setViewportSize({width:1000,height:700});
   assert.ok(await q('save').isVisible()&&await q('sheet-tabs').isHidden());
   assert.equal(await q('track-settings').getAttribute('popover'),'auto');
   assert.deepEqual(errors,[]);
  }finally{await page.close();}
 }
 console.log('Phone passed: one bar of tools, one sheet at a time, every command under its tab, selection row, bar ruler, overview bars, back to wide');
}
