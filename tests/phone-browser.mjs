// The Studio on a phone (src/phone.mjs, src/phone-card.mjs, src/tuning-panel.mjs, src/rhythm-board.mjs, src/note-zoom.mjs, src/phone.css): every control is in reach, what is changed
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
   assert.ok(whole.width>=width-1&&whole.height>height*(height>700?.55:.46),'the roll has the room: '+JSON.stringify(whole));
   // Playback, Draw, Erase and history stay in one bar, inside the screen, tall enough to hit.
   for(const id of ['play','stop','loop','mic','draw-tool','erase','undo','redo']){
    const b=await q(id).boundingBox();
    assert.ok(b&&b.x>=0&&b.x+b.width<=width+.5&&b.height>=44,id+' '+JSON.stringify(b));
   }
   assert.ok(await q('pause').isHidden());
   // The bar that was chosen for a phone, from the left. Play and Draw are the big ones, and Draw is under the right thumb.
   const across=await page.locator('.roll-controls button:visible').evaluateAll(all=>all.map(b=>[b.id,b.getBoundingClientRect()]).sort((a,b)=>a[1].x-b[1].x).map(([id,r])=>[id,r.width]));
   assert.deepEqual(across.map(([id])=>id),['undo','redo','loop','stop','play','erase','draw-tool']);
   {const [name,tools,focus,row,tabs]=[await page.locator('.nv-home').boundingBox(),await q('play-bar').boundingBox(),await q('focus-canvas').boundingBox(),await q('project-button').boundingBox(),await q('menu-tabs').boundingBox()];
   assert.ok(tools.x>=name.x+name.width-1&&tools.x+tools.width<=focus.x+1&&tools.y+tools.height<=row.y+3,'playback is on the line of the name, before focus '+JSON.stringify([name,tools,focus,row]));
   assert.ok(row.x===0&&row.width===width&&row.y+row.height<=tabs.y+1,'the project has a line to itself over the tabs');
   const parts=await q('project-button').locator(':scope > *').evaluateAll(a=>a.map(x=>x.getBoundingClientRect()).map(r=>[r.left,r.top+r.height/2]));assert.ok(parts.every(([x,y],i)=>!i||x>parts[i-1][0]&&Math.abs(y-parts[0][1])<1.5),'one after the other');}
   for(const big of ['play','draw-tool'])assert.ok(across.every(([id,w])=>['play','draw-tool'].includes(id)||w*1.4<Object.fromEntries(across)[big]),big+' is big '+JSON.stringify(across));
   assert.equal(await q('draw-tool').getAttribute('aria-label'),'Draw · Note');
   assert.equal(await page.locator('.bar-number').first().textContent(),'1','the ruler counts bars');
   // A tap on a track goes to it and opens its card.
   const name=page.locator('.track-title');
   // Mute has room for a thumb, and does not choose the track.
   const mute=page.locator('.track-mute').nth(1),target=await mute.boundingBox();
   assert.ok(target.width>=44&&target.height>=44,'mute '+JSON.stringify(target));
   for(const on of ['true','false']){await page.touchscreen.tap(target.x+3,target.y+3);assert.equal(await mute.getAttribute('aria-pressed'),on);}
   assert.equal(await name.nth(0).getAttribute('aria-pressed'),'true');
   // So does the level. It is shown large in the corner while a finger holds it.
   {const r=await page.locator('.track-fader').nth(1).boundingBox();assert.ok(r.width>=44&&r.height>=40,'level '+JSON.stringify(r));
   await page.touchscreen.tap(r.x+r.width/2,r.y+r.height/2);assert.match(await q('level-zoom').locator('b').textContent(),/^(4[5-9]|5[0-5])%$/);await page.getByLabel(/^Volume of/).nth(1).fill('100');}
   const card=q('phone-card'),press=text=>card.getByRole('button',{name:text,exact:true}).tap();
   await name.nth(1).tap();await card.waitFor();assert.equal(await name.nth(1).getAttribute('aria-pressed'),'true');assert.ok(await q('track-settings').isHidden());
   assert.equal(await card.getByLabel('Name of the track').inputValue(),await name.nth(1).locator('strong').textContent());
   for(const control of await card.locator('button:visible,select').all()){const r=await control.boundingBox();assert.ok(r.height>=44&&r.width>=36&&r.x>=0&&r.x+r.width<=width,await control.textContent()+' '+JSON.stringify(r));}
   assert.ok(await card.evaluate(c=>c.scrollWidth<=c.clientWidth));
   const before=await q('tracks-list').locator('select[aria-label^=Instrument]').inputValue();
   // Sound opens a wall of every sound. A tap sets one, and the track plays with it.
   const wall=q('sound-wall'),kindTab=text=>wall.getByRole('tab',{name:text,exact:true}).tap(),pickSound=text=>wall.getByRole('group').getByRole('button',{name:text,exact:true}).tap();
   const plays=()=>q('tracks-list').locator('select[aria-label^=Instrument]').evaluate(s=>[s.selectedOptions[0].text,[...s.options].filter(o=>!o.value.startsWith('+')).map(o=>o.text)]);
   const had=await plays();await press('Browse and hear instruments');await wall.waitFor();assert.equal(await card.count(),0);
   const at=await wall.boundingBox(),under=await q('play').boundingBox();assert.ok(at.x===0&&at.width===width&&at.y+at.height<=under.y,'the wall leaves the tracks and playback '+JSON.stringify(at));
   await page.evaluate(()=>{window.__voices=0;const start=AudioScheduledSourceNode.prototype.start;AudioScheduledSourceNode.prototype.start=function(...a){window.__voices++;return start.apply(this,a);};const post=MessagePort.prototype.postMessage;MessagePort.prototype.postMessage=function(...a){window.__voices++;return post.apply(this,a);};});
   await kindTab('Keys, mallets');
   for(const b of await wall.locator('button').all()){await b.scrollIntoViewIfNeeded();const r=await b.boundingBox();assert.ok(r.height>=40&&r.width>=44&&r.x>=0&&r.x+r.width<=width+.5,await b.textContent()+' '+JSON.stringify(r));}
   await pickSound('Marimba');assert.equal((await plays())[0],'Marimba');assert.equal(await wall.locator('.sounds [aria-pressed=true]').textContent(),'Marimba');
   await page.waitForFunction(()=>__voices>0,null,{timeout:3000});   // and it is heard
   await pickSound('Kalimba');assert.deepEqual(await plays(),['Kalimba',[...had[1],'Kalimba']],'a sound that was only tried does not stay in the project');
   await q('undo').tap();assert.equal((await plays())[0],'Marimba');await q('undo').tap();assert.deepEqual(await plays(),had);
   // The other track's sound, from the same wall; and a sound by its name.
   await name.nth(0).tap();await wall.getByRole('heading',{name:'Sound for '+await name.nth(0).locator('strong').textContent()}).waitFor();
   await wall.getByRole('button',{name:'Find a sound'}).tap();await wall.getByRole('searchbox').fill('harp');await pickSound('Harp');assert.equal((await plays())[0],'Harp');
   await name.nth(1).tap();await kindTab('This song');await pickSound('Harp');assert.deepEqual((await plays())[1].filter(n=>n==='Harp').length,1,'both tracks share it');
   await wall.getByRole('button',{name:'Done'}).tap();assert.equal(await wall.count(),0);
   await name.nth(1).tap();await card.waitFor();
   assert.notEqual(await q('tracks-list').locator('select[aria-label^=Instrument]').inputValue(),before);
   await press('More settings');await q('track-settings').waitFor();assert.equal(await card.count(),0);
   // Only that track's: another name turns the open sheet to that one.
   const rows=()=>page.locator('.track-row').evaluateAll(r=>r.map(x=>x.dataset.trackId));
   assert.deepEqual(await rows(),['t2']);await name.nth(0).tap();
   assert.ok(await q('track-settings').isVisible());assert.deepEqual(await rows(),['t1']);
   const choice=q('tuning-panel'),pick=text=>choice.getByRole('button',{name:text,exact:true}).tap(),look=text=>choice.getByRole('tab',{name:text,exact:true}).tap();
   // The tunings are in a row above the notes. A second one fits beside the first, and no step's name runs off the edge.
   const inRow=async()=>{for(const b of await page.locator('#pitch-stack :is(.system-tag,[data-action],#add-tuning)').all()){const r=await b.boundingBox();assert.ok(r.x>=0&&r.x+r.width<=width+.5&&r.y+r.height<=whole.y+1&&r.height>=44,'tuning row '+JSON.stringify(r));}};
   await inRow();await q('add-tuning').tap();await pick('12 equal');await pick('Done');await page.locator('.degree-label').filter({hasText:'+1'}).first().waitFor({state:'attached'});
   if(width>=390)await inRow();
   assert.deepEqual(await page.locator('.degree-label').evaluateAll(l=>l.filter(x=>x.getBoundingClientRect().left<x.ownerSVGElement.getBoundingClientRect().left).map(x=>x.textContent)),[]);
   await q('undo').tap();
   // The cards: tap the thing, change it at once, and the notes stay as they are behind it.
   assert.ok(await q('sheet-close').isHidden(),'choosing a tuning closed the sheet');
   const tag=kind=>page.locator('#'+kind+'-list .system-tag').first(),tapAway=async()=>{const r=await canvas();await page.touchscreen.tap(r.x+r.width-3,r.y+r.height-12);};
   const cardFits=async what=>{
    const b=await card.boundingBox();assert.ok(b.x>=0&&b.x+b.width<=width&&b.y>=0&&b.y+b.height<=height,what+' '+JSON.stringify(b));
    assert.ok(await card.evaluate(c=>c.scrollWidth<=c.clientWidth),what+' has no sideways scroll');
    for(const control of await card.locator('button,select').all()){const r=await control.boundingBox();assert.ok(r.height>=44&&r.width>=44,what+' '+await control.textContent()+' '+JSON.stringify(r));}
    assert.deepEqual(await canvas(),whole,what+' moves nothing');
   };
   const pitches=()=>page.locator('.event').evaluateAll(all=>all.map(e=>e.getAttribute('d')??e.getAttribute('y1')).join());
   const rootHz=()=>choice.getByLabel('Root frequency in Hz').inputValue();
   // Choosing a tuning: the kinds on the left, and beside them a picture and what can be changed. It covers only the notes.
   {
   const name=()=>tag('pitch').textContent(),events=()=>page.locator('.event').evaluateAll(all=>all.map(e=>Math.round(e.getBoundingClientRect().y*4)).join()),undoes=()=>q('undo').getAttribute('aria-label');
   const panelFits=async what=>{
    const b=await choice.boundingBox(),row=await q('pitch-list').boundingBox(),bar=await page.locator('.roll-controls').boundingBox();
    assert.ok(b.x===0&&b.width===width&&b.y>=row.y+row.height-1&&b.y+b.height<=bar.y+.5,what+' '+JSON.stringify(b));
    assert.ok(await choice.locator('.side').evaluate(e=>e.scrollWidth<=e.clientWidth),what+' has no sideways scroll');
    for(const control of await choice.locator('button,input').all()){const r=await control.boundingBox();assert.ok(r.height>=40&&r.width>=36&&r.x>=0&&r.x+r.width<=width+.5,what+' '+await control.getAttribute('aria-label')+' '+JSON.stringify(r));}
    assert.deepEqual(await canvas(),whole,what+' moves nothing');
   };
   const start=await events(),first=await undoes(),lines=()=>page.locator('.degree-label').count(),had=await lines();
   await tag('pitch').tap();await panelFits('equal');assert.equal(await choice.locator('[aria-pressed=true]').first().textContent(),'31');
   await pick('19 equal');assert.equal(await name(),'19edo');const in19=await events();assert.notEqual(in19,start);
   await page.waitForFunction(()=>document.getElementById('play').disabled||!document.getElementById('pause').hidden,null,{timeout:4000});   // the song is heard in it
   await pick('22 equal');await pick('19 equal');assert.equal(await events(),in19,'every choice starts from the song as it was');
   await q('undo').tap();assert.equal(await name(),'31edo');assert.equal(await events(),start);assert.equal(await undoes(),first,'the tuning and its notes are one edit');assert.equal(await lines(),had);
   // With the lock off, notes stay where they are.
   const lock=page.locator('#pitch-list [data-action=snap]').first();await lock.tap();await pick('5 equal');assert.equal(await name(),'5edo');assert.equal(await events(),start);await q('undo').tap();
   if(await lock.getAttribute('aria-pressed')!=='true')await lock.tap();
   await pick('13 equal');await pick('Period 3/1');assert.equal(await name(),'13-EDT');
   const type=async(label,text)=>{const f=choice.getByRole('textbox',{name:label});await f.tap();await f.fill(text);await f.press('Enter');await page.waitForTimeout(60);};
   await type('Other period','nonsense');assert.equal(await name(),'13-EDT');await type('Other period','5/2');assert.equal(await name(),'13-ED(5/2)');
   await pick('Period 2/1');await type('Number of steps','23');assert.equal(await name(),'23edo');
   // Looking changes nothing. A ratio on the lattice goes out and comes back.
   await look('Just');await panelFits('just');assert.equal(await name(),'23edo');
   await pick('5-limit');assert.equal(await name(),'5-limit chromatic · 12');const ratio=text=>choice.locator('.node[aria-label="'+text+'"]').tap();
   await ratio('9/5');assert.equal(await name(),'Just intonation · 11');await ratio('9/5');assert.equal(await name(),'5-limit chromatic · 12');await ratio('1/1');assert.equal(await name(),'5-limit chromatic · 12');
   await look('MOS');await panelFits('MOS');await pick('Fewer notes');await pick('More notes');assert.equal(await name(),'5L 2s');
   await pick('Period 3/1');assert.match(await name(),/^\d+L \d+s$/,'a generator in cents has a name in any period');await pick('Period 2/1');
   await look('Tempered');await panelFits('tempered');await pick('Porcupine');assert.equal(await name(),'Porcupine[8] · CWE');await panelFits('Porcupine');await pick('More notes');assert.equal(await name(),'Porcupine[15] · CWE');await pick('22-EDO');assert.equal(await name(),'Porcupine[15] · 22edo');
   // It opens on what the tuning is. Undo is one step, also from another kind.
   await pick('Done');assert.equal(await choice.count(),0);await tag('pitch').tap();assert.equal(await choice.locator('[aria-selected=true]').textContent(),'Tempered');
   await q('undo').tap();assert.equal(await name(),'31edo');assert.equal(await choice.locator('[aria-selected=true]').textContent(),'Equal');assert.equal(await events(),start);
   // The tap that closes it draws no note, and the same tuning again closes it too.
   const drawn=await page.locator('.event').count(),bar=await page.locator('.roll-controls').boundingBox();
   if((await choice.boundingBox()).y+(await choice.boundingBox()).height<bar.y-20){await page.touchscreen.tap(width-30,bar.y-14);assert.equal(await choice.count(),0);await tag('pitch').tap();}
   assert.equal(await page.locator('.event').count(),drawn);await tag('pitch').tap();assert.equal(await choice.count(),0);
   // Added ones: the next choice takes the last one's place, its lines come back with undo, and it can be changed itself.
   const all=()=>page.locator('#pitch-list .system-tag').allTextContents(),shown=()=>page.locator('#pitch-list [data-action=show][aria-pressed=true]').count();
   await q('add-tuning').tap();assert.deepEqual(await all(),['31edo']);await pick('22 equal');await pick('15 equal');assert.deepEqual(await all(),['31edo','15edo']);
   await page.locator('#pitch-list .system-tag').nth(1).tap();await look('Tempered');await pick('Orwell');assert.deepEqual(await all(),['31edo','Orwell[22] · CWE']);assert.equal(await events(),start);
   await q('undo').tap();assert.deepEqual(await all(),['31edo','15edo']);assert.equal(await shown(),2,'an added tuning keeps its lines');
   await q('undo').tap();assert.deepEqual(await all(),['31edo']);assert.equal(await choice.count(),0,'it closes when its tuning is gone');
   await q('add-tuning').tap();await pick('Root, scale and more');assert.ok(await page.locator('#tonal-panel > summary').isVisible());await page.keyboard.press('Escape');assert.equal(await choice.count(),0);
   await q('stop').tap();
   }
   // More: the root, exact values, and what tied notes do.
   const openMore=async()=>{if(!await choice.count())await tag('pitch').tap();await pick('Root, scale and more');};
   await openMore();assert.deepEqual(await canvas(),whole,'More moves nothing');assert.ok(await choice.locator('.side').evaluate(e=>e.scrollWidth<=e.clientWidth));
   for(const control of await choice.locator('.own :is(button,input)').all()){const r=await control.boundingBox();assert.ok(r.height>=40&&r.width>=44,'More '+JSON.stringify(r));}
   await pick('Root octave up');assert.equal(await rootHz(),'440');assert.ok(await q('rail-dependencies').isHidden(),'the switch has answered what tied notes do');
   await pick('Root octave down');assert.equal(await rootHz(),'220');
   await pick('Root note down');assert.equal(await rootHz(),'207.652');
   await q('undo').tap();assert.equal(await rootHz(),'220','one edit to undo, with the panel still open');
   await choice.getByRole('switch',{name:'Notes move with the tuning'}).tap();
   const still=await pitches();await pick('Root octave up');assert.equal(await pitches(),still,'notes keep their pitch');await q('undo').tap();
   await pick('Done');
   // Every rhythm at once: rows or a wheel, for the same rhythms and with the same settings.
   {
   const board=q('rhythm-board'),key=text=>board.getByRole('button',{name:text,exact:true}).tap();
   const boardFits=async what=>{
    const b=await board.boundingBox(),row=await q('systems').boundingBox(),mixer=await page.locator('.mixer-row').boundingBox();
    assert.ok(b.x>=0&&b.x+b.width<=width&&Math.abs(b.y-mixer.y-mixer.height)<1.5&&b.y+b.height<=row.y+1.5,what+' '+JSON.stringify(b));
    assert.ok(await board.evaluate(e=>e.scrollWidth<=e.clientWidth),what+' has no sideways scroll');
    for(const control of await board.locator('button:not(.cell)').all()){const r=await control.boundingBox();assert.ok(r.height>=44&&r.width>=40&&r.x>=0&&r.x+r.width<=width,what+' '+await control.textContent()+' '+JSON.stringify(r));}
   };
   const hits=n=>board.locator('.lane').nth(n).locator('.cell:not(.again)').evaluateAll(all=>all.map(c=>c.dataset.hit).join(''));
   const chips=()=>page.locator('#beat-list .system-tag').allTextContents(),undoLabel=()=>q('undo').getAttribute('aria-label');
   await tag('beat').tap();await boardFits('one rhythm');
   await key('More settings');await key('3');assert.equal(await q('rhythm-subdivision').inputValue(),'3');await key('None');
   await key('Steps down');assert.deepEqual(await chips(),['3/4']);await q('undo').tap();assert.deepEqual(await chips(),['4/4']);
   await tag('beat').tap();assert.equal(await board.count(),0,'the same rhythm again closes it');
   // A polyrhythm is two taps, is drawn at once, and is one edit.
   const lines=()=>page.locator('.rhythm-guide').count(),linesBefore=await lines(),last=await undoLabel();
   await q('add-rhythm').tap();assert.ok(await q('new-beat').isHidden());await boardFits('the numbers');
   await key('Add 3');assert.deepEqual(await chips(),['4/4','3 in 4']);assert.ok(await lines()>linesBefore);await boardFits('two rhythms');
   await q('undo').tap();assert.deepEqual(await chips(),['4/4']);assert.equal(await undoLabel(),last,'one edit');await q('redo').tap();
   // Its bar is the first one's bar, also when that changes, until it has a bar of its own.
   await key('Rhythm 4/4');await key('Steps up');assert.deepEqual(await chips(),['5/4','3 in 5']);await key('Steps down');
   await key('Rhythm 3');await key('Own bar');assert.deepEqual(await chips(),['4/4','3/4']);await key('Same bar');assert.deepEqual(await chips(),['4/4','3 in 4']);
   for(let n=0;n<5;n++)await key('Steps up');
   for(let n=0;n<5;n++)await key('Hits down');
   assert.equal(await hits(1),'10010010');
   await key('Step 2 of 8, silent');assert.equal(await hits(1),'11010010');await key('Step 2 of 8, played');assert.equal(await hits(1),'12010010');
   await key('Step 2 of 8, accented');assert.equal(await hits(1),'10010010');
   // Hear starts sound by itself, lights the steps, and gives way to Play.
   await key('Hear');await board.locator('.cell.lit').first().waitFor();await key('Rhythm 4/4');await board.getByRole('button',{name:'Stop',exact:true}).waitFor();
   await q('play').tap();await board.getByRole('button',{name:'Hear',exact:true}).waitFor();assert.equal(await board.locator('.lit').count(),0);await q('stop').tap();
   // The wheel is remembered. A tap changes a step, and going around a ring turns it.
   await key('Wheel');await boardFits('the wheel');assert.equal(await board.locator('.dot').count(),12);await key('Done');await tag('beat').tap();
   const w=await board.locator('.wheel').boundingBox(),ring=await board.locator('.ring').nth(1).evaluate(c=>c.r.baseVal.value),cx=w.x+w.width/2,cy=w.y+w.height/2;
   await page.touchscreen.tap(cx,cy-ring);assert.equal(await board.locator('.dot').nth(4).getAttribute('data-hit'),'2');
   await page.mouse.move(cx,cy-ring);await page.mouse.down();
   for(let a=0;a<=90;a+=9)await page.mouse.move(cx+ring*Math.sin(a*Math.PI/180),cy-ring*Math.cos(a*Math.PI/180));
   await page.mouse.up();
   assert.match(await undoLabel(),/Offset/);const at=await board.locator('.dot').nth(4).evaluate(c=>[c.cx.baseVal.value,c.cy.baseVal.value]);
   assert.ok(Math.abs(at[0]-ring)<.01&&Math.abs(at[1])<.01,'two steps of eight are a quarter turn '+at);
   await key('Rows');await key('Rhythm 8');await key('Remove');assert.deepEqual(await chips(),['4/4']);await q('undo').tap();assert.equal((await chips()).length,2);
   await key('Rhythm 8');await key('More settings');await key('All rhythm settings');await tab('rhythm').waitFor();assert.equal(await board.count(),0);
   await q('sheet-close').tap();while((await chips()).length>1)await q('undo').tap();
   }
   await q('phone-tempo').tap();if(await card.locator('h2').textContent().catch(()=>'')!=='Tempo')await q('phone-tempo').tap();
   await cardFits('tempo');await press('Tempo up by 10');await press('Tempo down');assert.match(await q('phone-tempo').textContent(),/109$/);
   await page.keyboard.press('Escape');assert.equal(await card.count(),0);
   // Undoing an added tuning closes its panel.
   await q('add-tuning').tap();await pick('12 equal');
   await page.locator('#pitch-list .system-tag').nth(1).tap();await pick('13 equal');
   assert.equal(await page.locator('#pitch-list .system-tag').nth(1).textContent(),'13edo');
   await q('undo').tap();await q('undo').tap();await choice.waitFor({state:'detached'});
   await tag('beat').tap();await q('rhythm-board').getByRole('button',{name:'More settings',exact:true}).tap();await q('rhythm-board').getByRole('button',{name:'All rhythm settings',exact:true}).tap();await tab('rhythm').waitFor();
   // One sheet at a time, with the roll and the bars around it.
   for(const [n,id] of [['rhythm','rhythm-panel'],['sound','instrument-browse'],['track','tracks-list']]){
    await tab(n).tap();await q(id).waitFor();
    assert.equal(await tab(n).getAttribute('aria-pressed'),'true');
    const open=await page.evaluate(()=>[document.getElementById('rhythm-panel').dataset.expanded==='true',
     document.getElementById('sound-picker').open,document.getElementById('track-settings').matches(':popover-open')].filter(Boolean).length);
    assert.equal(open,1,n+' is the only sheet');
    const roll=await canvas(),tabs=await q('sheet-tabs').boundingBox(),row=await q('systems').boundingBox(),bar=await page.locator('.roll-controls').boundingBox();
    assert.ok(roll.height>90&&roll.y+roll.height<=tabs.y+1,n+' leaves the notes in view');
    assert.ok(tabs.y<row.y&&row.y+row.height<=bar.y+1&&bar.y+bar.height<=height+.5);
    await fits(n);
   }
   await q('sheet-close').tap();
   assert.ok(await q('sheet-tabs').isHidden());assert.deepEqual(await canvas(),whole);
   // Notes are edited by hand: tap to add, choose and let go; drag to move. Keys for the chosen ones take the place of the
   // rhythm row and move nothing. Every gesture has its check in XenRoll; here it is that the app uses them.
   const keys=q('note-keys'),pressKey=name=>keys.locator('[data-key='+name+']').tap(),bass=()=>page.locator('.event:not(.other-track)'),count=async()=>{await q('fit').evaluate(b=>b.click());return page.locator('.event').count();};
   const middle=async n=>{const r=await bass().nth(n).boundingBox();return [r.x+r.width/2,r.y+r.height/2];},fingers=await page.context().newCDPSession(page);
   const drag=async([x,y],dx,dy)=>{const t=(type,points)=>fingers.send('Input.dispatchTouchEvent',{type,touchPoints:points});await t('touchStart',[{x,y}]);for(let i=1;i<=6;i++)await t('touchMove',[{x:x+dx*i/6,y:y+dy*i/6}]);await t('touchEnd',[]);};
   const place=()=>bass().first().evaluate(e=>{const r=e.getBoundingClientRect();return [r.left,r.width,(r.top+r.bottom)/2].map(n=>Math.round(n*10)/10);});
   assert.ok(await keys.isHidden());const home=await place();
   await drag(await middle(0),4,-15);const up=await place();assert.ok(up[2]<home[2]&&up[2]>home[2]-12&&up[0]===home[0],'one step up, and no other way '+home+' '+up);
   await q('undo').tap();assert.deepEqual(await place(),home);
   // A finger that rests carries the note right under it. The corner shows it larger, in the full view too, and nothing there takes a touch.
   const zoom=q('note-zoom'),finger=(type,...at)=>fingers.send('Input.dispatchTouchEvent',{type,touchPoints:at.length?[{x:at[0],y:at[1]}]:[]}),label=()=>zoom.locator('.name.now').textContent();
   const lock=page.locator('#pitch-list [data-action=snap]').first(),unlocked=await lock.getAttribute('aria-pressed')==='false';if(unlocked)await lock.tap();
   for(const full of [false,true]){
    if(full)await q('focus-canvas').tap();
    const before=await place(),[x,y]=await middle(1),second=async()=>{const [,at]=await middle(1);return at;};
    await finger('touchStart',x,y);await zoom.waitFor();
    const box=await zoom.boundingBox();assert.ok(box.x+box.width>width-14&&box.x+box.width<=width&&box.y>=0&&box.y<=10&&box.x>width/2,'the upper right '+JSON.stringify(box));
    const from=await label();assert.deepEqual(await zoom.locator('.bar-name').allTextContents(),['1','2']);assert.equal(await zoom.locator('.name').count(),5);
    // An 80 px drag can span exactly one octave on a short screen, repeating the step label.
    let worst=0,halfway;for(let i=1;i<=20;i++){await finger('touchMove',x,y-i*4);await page.waitForTimeout(25);if(i===10)halfway=await label();worst=Math.max(worst,Math.abs(await second()-(y-i*4)));}
    assert.ok(worst<5,'under the finger all the way: '+worst);const to=await label();assert.ok(halfway!==from||to!==from,'the step changes during the drag');assert.match(to,/^\d+[\\/]\d+$/,'a step: '+to);assert.match(await zoom.locator('.cents').textContent(),/^\d+¢$/);
    assert.deepEqual(await zoom.boundingBox(),box,'it keeps still');
    const across=await page.evaluate(()=>{const all=[...document.querySelectorAll('.cycle-guide')].map(l=>l.getBoundingClientRect().x);return all[1]-all[0];});
    await finger('touchMove',x+across/2,y-80);await page.waitForTimeout(80);assert.deepEqual(await zoom.locator('.bar-name').allTextContents(),['2','3'],'the next bar');
    await finger('touchEnd');await zoom.waitFor({state:'detached'});assert.match(await q('undo').getAttribute('aria-label'),/Move/);
    await q('undo').tap();if(await keys.isVisible())await pressKey('done');assert.deepEqual(await place(),before,'one edit');
    if(full)await q('exit-focus').tap();
   }
   if(unlocked)await lock.tap();
   await page.touchscreen.tap(...await middle(0));await keys.waitFor();
   assert.equal(await page.locator('.event.selected').count(),1);assert.deepEqual(await canvas(),whole);assert.ok(await q('move-keys').isHidden());
   await pressKey('move');assert.ok(await q('move-keys').isVisible());
   for(const key of await keys.locator('button').all()){const b=await key.boundingBox();assert.ok(b.x>=0&&b.x+b.width<=width+.5&&b.width>=(width<350?32:41)&&b.height>=44,await key.textContent()+' '+JSON.stringify(b));}
   assert.ok((await bass().first().boundingBox()).y<(await keys.boundingBox()).y,'the chosen note is above the keys');
   const seen=await place();
   for(const [there,back,at] of [['up','down',2],['octave-up','octave-down',2],['later','earlier',0],['longer','shorter',1]]){
    await pressKey(there);const now=await place();assert.ok(at===2?now[2]<seen[2]:now[at]>seen[at],there+' '+seen+' '+now);
    await pressKey(back);await page.waitForTimeout(50);
   }
   assert.equal((await place())[1],home[1]);
   await pressKey('several');await page.touchscreen.tap(...await middle(1));assert.equal(await page.locator('.event.selected').count(),2);
   const all=await count();await pressKey('duplicate');assert.equal(await count(),all+2);await pressKey('delete');assert.equal(await count(),all);assert.ok(await keys.isHidden());
   // Copy adds nothing. Then a tap says where the copy goes, a drag looks around, and the original is never covered.
   const starts=()=>bass().evaluateAll(a=>a.map(e=>Math.round(e.getBoundingClientRect().x)).sort((x,y)=>x-y)),copy=async()=>{await page.touchscreen.tap(...await middle(0));await keys.waitFor();await pressKey('copy');};
   assert.ok(await q('paste-notes').isHidden());const was=await starts();await copy();assert.equal(await bass().count(),was.length);assert.ok(await keys.isHidden());assert.ok(await q('paste-notes').isVisible());
   {const r=await canvas();await page.touchscreen.tap(r.x+r.width*.75,r.y+r.height*.5);await keys.waitFor();}
   assert.equal(await bass().count(),was.length+1,'the copy, and no new note');const [spot]=await page.locator('.event.selected').evaluateAll(a=>a.map(e=>e.getBoundingClientRect().x));{const r=await canvas();assert.ok(spot>r.x+r.width*.5&&spot<=r.x+r.width*.75+1,'where the tap was');}
   assert.ok(await q('paste-notes').isHidden());await pressKey('delete');
   await copy();await q('paste-notes').tap();await keys.waitFor();assert.equal(await bass().count(),was.length+1);assert.ok(await page.locator('.event.selected').count()===1);await pressKey('delete');
   // On another track: the tap on it opens no card over the notes.
   {await copy();const tracks=page.locator('.track-title'),on=await tracks.evaluateAll(a=>a.findIndex(t=>t.getAttribute('aria-pressed')==='true')),other=await tracks.count()-1-on,r=await canvas();
   await tracks.nth(other).tap();assert.equal(await q('phone-card').count(),0);const had=await bass().count();await page.touchscreen.tap(r.x+r.width*.75,r.y+r.height*.5);await keys.waitFor();assert.equal(await bass().count(),had+1,'on the other track');
   await pressKey('delete');await tracks.nth(on).tap();if(await q('phone-card').count())await page.locator('#phone-card .card-close').tap();}
   await copy();await q('deselect').tap();assert.ok(await q('paste-notes').isHidden());assert.equal(await count(),all);
   const empty=async()=>{const r=await canvas();return [r.x+r.width-30,r.y+r.height*.62];};
   await page.touchscreen.tap(...await empty());assert.equal(await count(),all+1);await pressKey('done');assert.ok(await keys.isHidden());
   // The drawing button still has curves, and Select for a box around notes. Erase works as it did.
   const tool=async name=>{await q('draw-tool').tap();await page.locator('[data-tool='+name+']').tap();};
   await tool('curve');assert.equal(await q('draw-tool').getAttribute('aria-label'),'Draw · Curve');
   const [cx,cy]=await empty();await drag([cx-40,cy+30],50,-20);assert.equal(await count(),all+2);
   await tool('select');const plot=await canvas();await drag([plot.x+70,plot.y+plot.height*.7],150,plot.height*.22);
   assert.ok(await page.locator('.event.selected').count()>1,'a box chooses');await keys.waitFor();assert.ok(await q('clipboard-tools').isHidden());
   await pressKey('done');await q('erase').tap();const total=await count();await page.touchscreen.tap(...await middle(0));assert.equal(await count(),total-1);
   await q('erase').tap();await tool('note');assert.equal(await q('draw-tool').getAttribute('aria-label'),'Draw · Note');
   while(!await q('undo').isDisabled())await q('undo').tap();
   await q('fit').evaluate(b=>b.click()).catch(()=>{});
   const plus=await q('add-tuning').boundingBox();assert.ok(plus.y+plus.height<=whole.y,'Add stays above the roll');
   assert.deepEqual(await canvas(),whole);
   await page.touchscreen.tap(...await middle(0));
   // Seven tabs. The open one fills the space under them, all in reach, and the notes stay where they are.
   const inside=async(what,el)=>{const b=await el.boundingBox();assert.ok(b&&b.x>=0&&b.x+b.width<=width+.5&&b.y+b.height<=height+.5&&b.height>=(height<=700?38:44),what+' '+JSON.stringify(b));};
   const commandsIn={'sound-menu':3,'file-menu':6,'selection-menu':6,'view-menu':8,'more-menu':5};
   for(const [id,least] of Object.entries(commandsIn)){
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
   }
   // Pressing the open tab closes the space, which goes to the notes.
   {const tab=q('tracks-menu-tab');await tab.tap();assert.ok(await q('track-strip').isVisible());assert.deepEqual(await canvas(),whole);
   await tab.tap();assert.ok(await q('track-strip').isHidden());const all=await canvas();assert.ok(all.y<whole.y-60&&Math.abs(all.y+all.height-whole.y-whole.height)<1.5,JSON.stringify(all));await tab.tap();assert.deepEqual(await canvas(),whole);}
   // The project: its title and defaults, at the top right.
   await inside('project',q('project-button'));await q('project-button').tap();await card.waitFor();await cardFits('project');
   await card.getByLabel('Title of the project').fill('Nocturne');await card.getByLabel('Title of the project').press('Enter');assert.equal(await q('project-button').locator('strong').textContent(),'Nocturne');
   await card.locator('.card-close').tap();await q('undo').tap();assert.equal(await q('project-button').locator('strong').textContent(),'Untitled');
   await fits('the menu');
   assert.equal(await page.locator('.app-name').textContent(),'XenStudio');assert.ok(await page.locator('.app-name').isVisible());
   await pressKey('done');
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
   assert.ok(await q('menu-tabs').isVisible()&&await q('sheet-tabs').isHidden());
   assert.ok(await q('draw-tool').isVisible()&&await q('erase').isVisible()&&await keys.isHidden());
   assert.equal(await q('track-settings').getAttribute('popover'),'auto');
   // There a tuning has the same panel, beside the notes or over them.
   await tag('pitch').click();assert.equal(await card.count(),0);await choice.waitFor();assert.equal(await choice.getAttribute('data-docked'),null);
   await page.setViewportSize({width:1200,height:760});await page.locator('#tuning-panel[data-docked=""]').waitFor({timeout:5000});
   for(const [answer,root] of [['follow','440'],['preserve','330']]){
    await choice.getByRole('button',{name:'Root, scale and more'}).click();const move=choice.getByRole('switch');if((await move.getAttribute('aria-checked')==='true')!==(answer==='follow'))await move.click();
    const was=await pitches(),hz=choice.getByLabel('Root frequency in Hz');await hz.fill(root);await hz.press('Enter');await page.waitForTimeout(80);
    assert.equal(await rootHz(),root);assert.equal(await pitches()===was,answer==='preserve',answer);
   }
   await choice.getByRole('button',{name:'Done'}).click();
   assert.deepEqual(errors,[]);
  }finally{await page.close();}
 }
 console.log('Phone passed: one bar of tools, a card beside what was tapped, a wall of sounds, rhythms as rows and on a wheel, tunings with their pictures, one sheet at a time, every command under its tab, selection row, bar ruler, overview bars, notes by hand with their keys, a zoom for a note that is carried, back to wide');
}
