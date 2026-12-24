// The Studio on a phone (src/phone.mjs, src/phone-card.mjs, src/phone.css): every control is in reach, what is changed
// most opens on a card beside it, whole panels open as one sheet, and nothing hangs over an edge.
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
   const card=q('phone-card'),press=text=>card.getByRole('button',{name:text,exact:true}).tap();
   assert.ok(await q('track-settings').isHidden()&&!await card.count());
   await name.nth(1).tap();await card.waitFor();
   assert.equal(await card.locator('h2').textContent(),await name.nth(1).locator('span').textContent());
   const before=await q('tracks-list').locator('select[aria-label^=Instrument]').inputValue();
   await card.getByLabel('Instrument',{exact:true}).selectOption({index:4});
   assert.notEqual(await q('tracks-list').locator('select[aria-label^=Instrument]').inputValue(),before);
   await press('Rename, move or remove this track');await q('track-settings').waitFor();assert.equal(await card.count(),0);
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
   // The cards: tap the thing, change it at once, and the notes stay as they are behind it.
   await q('sheet-close').tap();
   const tag=kind=>page.locator('#'+kind+'-list .system-tag').first(),tapAway=async()=>{const r=await canvas();await page.touchscreen.tap(r.x+r.width-3,r.y+r.height-12);};
   const cardFits=async what=>{
    const b=await card.boundingBox();assert.ok(b.x>=0&&b.x+b.width<=width&&b.y>=0&&b.y+b.height<=height,what+' '+JSON.stringify(b));
    assert.ok(await card.evaluate(c=>c.scrollWidth<=c.clientWidth),what+' has no sideways scroll');
    for(const control of await card.locator('button,select').all()){const r=await control.boundingBox();assert.ok(r.height>=44&&r.width>=44,what+' '+await control.textContent()+' '+JSON.stringify(r));}
    assert.deepEqual(await canvas(),whole,what+' moves nothing');
   };
   const pitches=()=>page.locator('.event').evaluateAll(all=>all.map(e=>e.getAttribute('d')??e.getAttribute('y1')).join());
   const rootHz=()=>q('rail-root-hz').inputValue();
   await tag('pitch').tap();await cardFits('tuning');
   await press('Steps up');assert.equal(await tag('pitch').textContent(),'32edo');
   assert.ok(await q('rail-dependencies').isHidden(),'the switch has answered what tied notes do');
   await press('Root octave up');assert.equal(await rootHz(),'440');
   await press('Root octave down');assert.equal(await rootHz(),'220');
   await press('Root note down');assert.equal(await rootHz(),'207.652');
   await q('undo').tap();assert.equal(await rootHz(),'220','one edit to undo, with the card still open');
   await card.getByRole('switch',{name:'Notes move with the tuning'}).tap();
   const still=await pitches();await press('Steps up');await press('Root octave up');assert.equal(await pitches(),still,'notes keep their pitch');
   await press('Temperament');await card.getByLabel('Preset').selectOption({index:1});
   assert.equal(await card.getByLabel('Preset').inputValue(),await q('rail-temp-preset').inputValue());await cardFits('a temperament');
   await press('Equal');
   // Holding runs on, as one edit.
   const plusStep=await card.getByRole('button',{name:'Steps up'}).boundingBox(),steps=async()=>Number(await q('rail-divisions').inputValue()),from=await steps();
   await page.mouse.move(plusStep.x+20,plusStep.y+20);await page.mouse.down();await page.waitForTimeout(1000);await page.mouse.up();
   const held=await steps();assert.ok(held>=from+2,'held '+from+' to '+held);
   await q('undo').tap();assert.equal(await steps(),from);
   // The tap that closes a card draws no note.
   await q('draw-tool').tap();await page.locator('[data-tool=note]').tap();await tag('pitch').tap();if(!await card.count())await tag('pitch').tap();
   const drawn=await page.locator('.event').count();await tapAway();assert.equal(await card.count(),0);assert.equal(await page.locator('.event').count(),drawn);
   await tag('beat').tap();await cardFits('rhythm');
   await press('3/4');assert.equal(await tag('beat').evaluate(b=>b.textContent),'3/4');
   await press('3');assert.equal(await q('rhythm-subdivision').inputValue(),'3');
   await card.getByRole('switch',{name:'Snap time'}).tap();assert.ok(!await q('rhythm-snap').isChecked());
   await card.getByRole('switch',{name:'Snap time'}).tap();
   await card.getByRole('switch',{name:'Show the lines'}).tap();assert.equal(await page.locator('.rhythm-guide').count(),0);
   await card.getByRole('switch',{name:'Show the lines'}).tap();
   await q('phone-tempo').tap();if(await card.locator('h2').textContent().catch(()=>'')!=='Tempo')await q('phone-tempo').tap();
   await cardFits('tempo');await press('Tempo up by 10');await press('Tempo down');assert.match(await q('phone-tempo').textContent(),/109$/);
   await page.keyboard.press('Escape');assert.equal(await card.count(),0);
   // An added tuning has a card too. Undoing the tuning takes its card away.
   await q('add-tuning').tap();await page.locator('[data-div="12"]').tap();
   await page.locator('#pitch-list .system-tag').nth(1).tap();await press('Steps up');
   assert.equal(await page.locator('#pitch-list .system-tag').nth(1).textContent(),'13edo');
   await q('undo').tap();await q('undo').tap();await card.waitFor({state:'detached'});
   await tag('pitch').tap();await press('All tuning settings');await tab('tuning').waitFor();assert.equal(await card.count(),0);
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
   // There a tuning opens its short form, which asks what the notes tied to it do.
   for(const [answer,root] of [['follow','440'],['preserve','330']]){
    await tag('pitch').click();assert.equal(await card.count(),0);
    await page.locator('#reference-editor [name=rootHz]').fill(root);await page.locator('#reference-editor .instrument-primary').click();
    const was=await pitches();await page.locator('[data-tied='+answer+']').click();
    await page.waitForFunction(hz=>document.getElementById('rail-root-hz').value===hz,root);
    assert.equal(await pitches()===was,answer==='preserve',answer);await q('tuning-rail-close').click();
   }
   assert.deepEqual(errors,[]);
  }finally{await page.close();}
 }
 console.log('Phone passed: one bar of tools, a card beside what was tapped, one sheet at a time, every command under its tab, selection row, bar ruler, overview bars, back to wide');
}
