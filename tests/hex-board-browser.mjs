// The HexBoard beside the piano roll or below it (src/hex-board.mjs). Its keys are level with their lines and play them, a
// song keeps the layout that is chosen in it, and a real board plays and lights up like the picture. The layouts and the
// choice between keys have their tests in XenCore, and the messages to a board in hex-device.test.mjs.
import assert from 'node:assert/strict';
import {openTuningMore,pickTuning} from './reveal-helper.mjs';
import {readFile} from 'node:fs/promises';
import {plugIn,shownBy} from './support/hexboard.mjs';

// Two chords of 31edo over a bass, on two tracks: 4:5:6 is 0 10 18.
const song='#tonnetz='+encodeURIComponent(JSON.stringify([2,31,'2/1',220,100,[[4,0,0,10,18],[4,0,13,23,0]]]));
/** Which frequencies start to sound, and how many of them stop. */
const listen=()=>{
 window.heard=[];window.ended=0;const make=BaseAudioContext.prototype.createOscillator;
 BaseAudioContext.prototype.createOscillator=function(){const o=make.call(this),start=o.start.bind(o);o.start=(...a)=>{window.heard.push(o.frequency.value);o.addEventListener('ended',()=>window.ended++);return start(...a);};return o;};
};

export async function verifyHexBoard(browser,url){
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true}),errors=[];page.setDefaultTimeout(10000);
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.addInitScript(plugIn);await page.addInitScript(listen);
 const q=id=>page.locator('#'+id),board=q('hex-board'),pick=page.locator('.hex-pick'),pause=(ms=250)=>page.waitForTimeout(ms),place=()=>page.locator('.canvas-layout').getAttribute('data-hex');
 const button=name=>board.getByRole('button',{name}),sum=()=>page.locator('.hex-sum span').allTextContents().then(t=>t.filter(Boolean).join(' · ')),marks=kind=>page.locator('.hex-marks .main.'+kind).allTextContents().then(t=>t.sort((a,b)=>a-b).join(' '));
 const middle=l=>l.evaluate(n=>{const r=n.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];}),named=(name,n=0)=>page.locator('.hex-key').filter({hasText:new RegExp('^'+name+'$')}).nth(n).locator('polygon');
 const saved=async()=>{const d=page.waitForEvent('download');await q('save').click();return readFile(await (await d).path(),'utf8');};
 const load=async text=>{await q('file').setInputFiles({name:'song.json',mimeType:'application/json',buffer:Buffer.from(text)});await q('status').filter({hasText:'Project loaded.'}).waitFor();await pause();};
 try{
  // Without a tuning there is nothing to lay out. With one, each key plays its note.
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();await q('canvas').focus();await page.keyboard.press('b');
  assert.equal(await page.locator('.hex-problem').innerText(),'Add a tuning to see it on the board.');assert.equal(await board.getByRole('button').count(),2,'it can be connected and moved, and nothing else');
  await page.keyboard.press('t');await pickTuning(page,'Equal','12 equal',{done:true});await pause();
  assert.equal(await page.locator('.hex-key').count(),133);assert.match(await sum(),/^Every step of 12 · /);
  const [first]=await page.evaluate(()=>{window.heard.length=window.ended=0;return [220];});
  await page.mouse.move(...await middle(named('0')));await page.mouse.down();await pause(80);await page.mouse.move(...await middle(named('5')),{steps:4});await pause(80);
  assert.equal(await marks('down'),'5');assert.match(await page.locator('.hex-said').textContent(),/^5\\12 +−?\d+\.0¢$/);await page.mouse.up();await pause(400);assert.equal(await marks('down'),'');
  const heard=await page.evaluate(()=>[window.heard,window.ended]),octaves=hz=>Math.log2(hz/first),part=x=>x-Math.floor(x+1e-9);
  assert.ok(Math.abs(part(octaves(heard[0][0])))<1e-4&&Math.abs(part(octaves(heard[0].at(-1)))-5/12)<1e-4,'the tonic, then the fourth: '+heard[0]);assert.equal(heard[1],heard[0].length,'every note stops');
  assert.equal(await page.locator('.event').count(),0,'playing writes nothing');

  // Beside the notes: the keys are level with the lines of their steps, and a sounding note's key with the note.
  await page.goto('about:blank');await page.goto(url+song);await page.locator('.event').first().waitFor({state:'attached'});await pause(600);
  assert.equal(await place(),'beside','it is open again after a reload');
  const height=n=>{const r=n.getBoundingClientRect();return r.y+r.height/2;},off=()=>page.evaluate(`(()=>{
   const height=${height},lines=[...document.querySelectorAll('#canvas .tonal-guide,#canvas .pitch-guide')].map(height),view=document.querySelector('.hex-view').getBoundingClientRect();
   const notes=[...document.querySelectorAll('#canvas .xenroll-notes [data-event-id]')].map(height),from=(n,all)=>Math.min(...all.map(y=>Math.abs(y-height(n)))),worst=list=>list.length?Math.max(...list):NaN;
   const keys=[...document.querySelectorAll('.hex-key polygon')].filter(k=>height(k)>view.top+3&&height(k)<view.bottom-3);
   return {keys:keys.length,step:Math.min(...lines.map((y,i)=>Math.min(...lines.slice(i+1).map(z=>Math.abs(z-y)),Infinity))),line:worst(keys.map(k=>from(k,lines))),note:worst([...document.querySelectorAll('.hex-marks .main.now polygon')].map(k=>from(k,notes)))};})()`);
  const flat=await off();assert.ok(flat.keys>100&&flat.step>2&&flat.line<.6&&flat.note<.6,JSON.stringify(flat));
  assert.equal(await marks('now'),'0 0 10 18');assert.equal(await sum(),'All notes have a key · Every step of 31 · 3.7 octaves');

  // Every note on the screen has its key marked, so that the highest one belongs to the highest note. Under the mouse, a note
  // and what sounds with it stand out, and stay so while the mouse goes to the board, over another chord on its way.
  const at=(start,which)=>page.evaluate(([start,which])=>{const all=[...document.querySelectorAll('#canvas .xenroll-notes [data-event-id]')].map(n=>n.getBoundingClientRect()),lefts=[...new Set(all.map(r=>Math.round(r.left)))].sort((a,b)=>a-b),r=all.filter(r=>Math.abs(r.left-lefts[start])<2).sort((a,b)=>a.y-b.y)[which];return [r.left+r.width*.6,r.y+r.height/2];},[start,which]);
  const keyed=kind=>page.locator('.hex-marks .main.'+kind+' polygon').evaluateAll(all=>all.map(p=>{const r=p.getBoundingClientRect();return {name:p.parentNode.textContent,x:r.x+r.width/2,y:r.y+r.height/2,ring:p.parentNode.classList.contains('at')};}).sort((a,b)=>a.y-b.y));
  assert.equal((await keyed('part')).map(k=>k.name).join(' '),'0 23 18 13 10 0 13 0');const [top]=await keyed('part');assert.ok(Math.abs(top.y-(await at(1,0))[1])<.6,'level with the highest note');
  await page.mouse.move(...await at(1,1));await pause(300);assert.equal(await marks('now'),'0 13 13 23');assert.equal((await keyed('now')).find(k=>k.ring).name,'23');assert.match(await page.locator('.hex-said').textContent(),/^23\\31 /);
  const ends=await page.locator('#canvas .hex-line.now').evaluateAll(all=>all.map(l=>Math.round(l.getBoundingClientRect().right))),begins=await page.evaluate(()=>[...new Set([...document.querySelectorAll('#canvas .xenroll-notes [data-event-id]')].map(n=>Math.round(n.getBoundingClientRect().left)))].sort((a,b)=>a-b)[1]);assert.ok(ends.length===4&&ends.every(x=>Math.abs(x-begins)<=2),'the lines lead from the keys to the notes: '+ends+' / '+begins);
  const chord=(await keyed('now')).filter(k=>k.y<600);await page.mouse.move(...await at(0,1),{steps:3});assert.equal(await marks('now'),'0 0 10 18','what is under the mouse');
  await page.mouse.move(chord[0].x,chord[0].y,{steps:4});assert.equal(await marks('now'),'0 13 13 23','the chord that it rested on is lit again');
  for(const k of chord){await page.mouse.move(k.x,k.y);await page.mouse.down();await pause(40);assert.equal(await marks('down'),k.name);assert.ok(await page.locator('#canvas .hit').count()>=1,'the note stands out');await page.mouse.up();}
  await pause(60);assert.equal(await page.locator('#canvas .hit').count(),0);assert.equal(await marks('now'),'0 13 13 23','and it is still lit once its keys are pressed');
  // Next and Previous move the playhead from notes to notes, and the board shows them.
  const moment=()=>q('position').textContent();await button('Go to the next notes').click();await pause(120);assert.equal(await moment(),'1.20 s');assert.equal(await marks('now'),'0 13 13 23');
  await button('Go to the next notes').click();await pause(120);assert.equal(await moment(),'1.20 s','there are no more');await button('Go back to the notes before').click();await pause(120);assert.equal(await moment(),'0.00 s');assert.equal(await marks('now'),'0 0 10 18');

  await page.mouse.move(...await middle(named('5')));await page.mouse.wheel(0,120);await pause();const moved=await off();assert.ok(moved.line<.6,'the wheel moves both: '+JSON.stringify(moved));await button('Fit the board').click();await pause();

  // A layout that is chosen is in the song: it is one step to undo, is saved, and comes back with the file.
  assert.equal(await pick.inputValue(),'compact');assert.ok(!(await saved()).includes('hexboard'),'a song without a choice has the file that it always had');
  await pick.selectOption('wicki-hayden');await pause();assert.match(await sum(),/ · 19 of 31 steps/);const chosen=await saved();
  assert.deepEqual(JSON.parse(chosen).hexboard,{layouts:{tuning:{steps:31,right:5,upRight:18,shift:0}}});
  await q('undo').click();await pause();assert.equal(await pick.inputValue(),'compact');assert.ok(!(await saved()).includes('hexboard'));
  const offRegister=JSON.parse(chosen);offRegister.hexboard.layouts.tuning.shift=124;
  await load(JSON.stringify(offRegister));
  await button('Fit the board').click();await pause();
  assert.equal(JSON.parse(await saved()).hexboard.layouts.tuning.shift,0,'Fit returns the saved quick layout to the music');
  await q('undo').click();await pause();assert.equal(JSON.parse(await saved()).hexboard.layouts.tuning.shift,124);
  await load(chosen);assert.equal(await pick.inputValue(),'wicki-hayden');
  await board.getByRole('group',{name:'next key in the row',exact:false}).first().getByRole('button',{name:'One step more'}).click();await pause();assert.equal(await pick.inputValue(),'custom');assert.equal(JSON.parse(await saved()).hexboard.layouts.tuning.right,6);

  // Below the notes, and back. The browser remembers it.
  assert.ok(await board.locator('.hex-grip').isHidden(),'beside the notes there is no handle');await button('below the notes').click();await pause();assert.equal(await place(),'below');
  // Its upper edge can be dragged for its height, and a double click there gives the usual one back.
  {const grip=board.locator('.hex-grip'),tall=async()=>(await board.boundingBox()).height,was=await tall(),b=await grip.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2,own=await board.boundingBox();assert.ok(Math.abs(y-own.y)<2&&Math.abs(b.height-10)<1&&Math.abs(b.width-own.width)<3,'the handle lies on the upper edge: '+JSON.stringify([b,own]));await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y-60,{steps:5});await page.mouse.up();await pause();const now=await tall();assert.ok(Math.abs(now-was-60)<3,'dragged from '+was+' to '+now);
  const c=await grip.boundingBox();await page.mouse.dblclick(c.x+c.width/2,c.y+c.height/2);await pause();assert.ok(Math.abs(await tall()-was)<2,'back to '+was);}
  
  const [roll,below]=[await q('canvas').boundingBox(),await board.boundingBox()];assert.ok(roll.y+roll.height<=below.y+1&&roll.height>150,JSON.stringify([roll,below]));
  assert.equal((await page.locator('#canvas .hex-name').allTextContents()).sort((a,b)=>a-b).join(' '),await marks('now'),'without a line to its key, a note has its name');
  await page.locator('.hex-layouts [data-layout=compact]').click();await pause();assert.match(await sum(),/ · Every step of 31/);
  await page.goto('about:blank');await page.goto(url+song);await page.locator('.event').first().waitFor({state:'attached'});await pause(600);assert.equal(await place(),'below');await button('beside the notes').click();await pause();assert.equal(await place(),'beside');

  // A real board. Its lights are the picture: gold for the tonic, white and dimmer for the chain of the tuning, and the tracks' colours for what is at the playhead.
  const lights=()=>page.evaluate(()=>window.hexBoard.lights),real=(what,...args)=>page.evaluate(([what,args])=>window.hexBoard[what](...args),[what,args]);
  await button('Connect a HexBoard').click();await q('status').filter({hasText:'The HexBoard is connected.'}).waitFor();assert.equal(await page.evaluate(()=>window.hexBoard.host),'XenStudio');
  const compare=async()=>{
   const shown=(await lights()).map(l=>shownBy(l)),keys=await page.locator('.hex-key').evaluateAll(all=>all.map(k=>({index:Number(k.dataset.key),layer:Number(k.dataset.layer),root:k.classList.contains('root'),text:k.textContent}))),at=new Map(keys.map(k=>[k.index,k]));
   const marked=await page.locator('.hex-marks g').evaluateAll(all=>all.map(g=>{const r=g.querySelector('polygon').getBoundingClientRect(),k=[...document.querySelectorAll('.hex-key')].find(k=>{const b=k.querySelector('polygon').getBoundingClientRect();return Math.hypot(b.x+b.width/2-r.x-r.width/2,b.y+b.height/2-r.y-r.height/2)<2;});return {index:Number(k.dataset.key),kind:g.classList[1],main:g.classList[0]==='main',track:/voice-(\d)/.exec(g.style.getPropertyValue('--c'))?.[1]};}));
   const by=new Map(marked.filter(m=>m.main).map(m=>[m.index,m])),plain=[[],[],[],[]];
   for(const [index,[r,g,b]] of shown.entries()){
    const key=at.get(index),mark=by.get(index),say='key '+index+' '+JSON.stringify([key,mark,[r,g,b]]);
    if(!key)assert.deepEqual([r,g,b],[0,0,0],say);
    else if(mark?.kind==='down')assert.ok(r===255&&g===255&&b===255,say);
    else if(mark){const [strong,weak]=mark.track==='1'?[b,Math.max(r,g)]:[g,Math.max(r,b)];assert.ok(strong>3*weak&&(mark.kind==='part'?strong>30&&strong<100:strong>200),say);}
    else if(key.root)assert.ok(r>g&&g>b,say);else{assert.ok(r===g&&g===b,say);plain[key.layer].push(r);}
   }
   const levels=plain.map(l=>new Set(l));assert.ok(levels.every(l=>l.size<=1),'each layer has one level');const list=levels.map(l=>[...l][0]).filter(x=>x!==undefined);assert.ok(list.every((x,i)=>!i||x<=list[i-1])&&list[0]>list.at(-1),'dimmer along the chain: '+list);return marked.length;
  };
  assert.ok(await compare()>=8);
  await page.mouse.move(700,20);await real('knob','down');await pause(120);assert.equal(await moment(),'1.20 s','the knob goes to the next notes');assert.equal(await marks('now'),'0 13 13 23');await compare();await real('knob','up');await pause(120);assert.equal(await moment(),'0.00 s');
  // Its keys do what the picture's do, several at once.
  const three=await page.evaluate(()=>{const all=[...document.querySelectorAll('.hex-key')].filter(k=>!k.classList.contains('root'));return ['5','8','13'].map(t=>Number(all.find(k=>k.textContent===t).dataset.key));});
  for(const k of three)await real('key',k);await pause(120);assert.equal(await marks('down'),'5 8 13');assert.equal(await page.locator('#canvas .hex-line.down').count(),3,'their lines are on the roll');await compare();
  await real('key',three[0],false);await pause(80);assert.equal(await marks('down'),'8 13');for(const k of three)await real('key',k,false);await pause(80);assert.equal(await marks('down'),'');await compare();
  await real('key',0);await pause(80);assert.equal(await marks('down'),'','a command button plays nothing');
  const says=text=>q('playback-status').filter({hasText:text}).waitFor({state:'attached'}),moving=()=>page.waitForFunction(()=>Number.parseFloat(document.getElementById('position').textContent)>.2);
  await real('knob','press');await says('Playing.');await moving();await compare();await real('knob','press');await says('Paused.');const there=await q('position').textContent();await pause(300);assert.equal(await q('position').textContent(),there,'the knob plays and pauses');
  // It stays connected without the picture, takes other lights with another layout, and can be dimmed.
  await q('hex-toggle').click();await pause();assert.equal(await board.isVisible(),false);await real('key',three[1]);await pause(80);assert.deepEqual(shownBy((await lights())[three[1]]),[255,255,255]);await real('key',three[1],false);
  await q('hex-toggle').click();await pause();const before=JSON.stringify(await lights());await pick.selectOption('bosanquet');await pause();assert.notEqual(JSON.stringify(await lights()),before);await compare();
  await page.getByLabel('Brightness of the HexBoard’s lights').fill('20');await pause(80);assert.ok((await lights()).every(l=>Math.max(...shownBy(l))<=60));await page.getByLabel('Brightness of the HexBoard’s lights').fill('100');
  // Giving it back, pulling the cable, and what is said when there is none.
  await button('Give the HexBoard back').click();await pause(80);assert.equal(await page.evaluate(()=>window.hexBoard.host),null);
  await button('Connect a HexBoard').click();await q('status').filter({hasText:'The HexBoard is connected.'}).waitFor();await real('key',three[0]);await pause(60);await real('unplug');await q('status').filter({hasText:'The HexBoard was unplugged.'}).waitFor();assert.equal(await marks('down'),'','nothing is left sounding');
  await page.evaluate(()=>{window.hexBoard.trouble='missing';});await button('Connect a HexBoard').click();await q('status').filter({hasText:'No HexBoard found. These are there: Some Keyboard.'}).waitFor();

  // The view of only the notes keeps it. Another tuning is on it at once, and a scale fades the rest.
  await q('focus-canvas').click();await pause(400);assert.ok(await board.isVisible());assert.ok((await off()).line<.6);await page.keyboard.press('Escape');await pause(400);
  await q('canvas').focus();await page.keyboard.press('t');await pickTuning(page,'Equal','19 equal');await pause();assert.match(await sum(),/Every step of 19/);
  await openTuningMore(page);await page.locator('#rail-degrees [data-degree="1"]').click();await pause();assert.deepEqual(await page.locator('.hex-key.out').evaluateAll(all=>[...new Set(all.map(k=>k.textContent))]),['1']);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}

 // On a phone it is below, from the More menu, and has no Connect where there is no MIDI.
 for(const midi of [true,false]){
  const phone=await browser.newPage({viewport:{width:402,height:712},hasTouch:true,isMobile:true}),wrong=[];phone.on('pageerror',e=>wrong.push(e.message));await phone.addInitScript(midi?plugIn:()=>{delete Navigator.prototype.requestMIDIAccess;});
  try{
   await phone.goto(url+song);await phone.locator('.event').first().waitFor({state:'attached'});await phone.locator('#hex-check').check();await phone.waitForTimeout(400);
   assert.equal(await phone.locator('.canvas-layout').getAttribute('data-hex'),'below');assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth),402);
   const room=await phone.locator('#hex-board').boundingBox();for(const b of await phone.locator('#hex-board :is(button,select):visible').all()){const r=await b.boundingBox();assert.ok(r.x>=room.x&&r.x+r.width<=room.x+room.width+.5&&r.y+r.height<=room.y+room.height+.5&&r.height>=42&&r.width>=32,await b.getAttribute('aria-label')+' '+JSON.stringify(r));}
   assert.equal(await phone.getByRole('button',{name:'Connect a HexBoard'}).count(),midi?1:0);
   const key=phone.locator('.hex-key').filter({hasText:/^5$/}).first(),r=await key.locator('polygon').boundingBox();assert.ok(r.width>=20,'keys are '+r.width+' px wide');
   const finger=await phone.context().newCDPSession(phone),x=r.x+r.width/2,y=r.y+r.height/2;await finger.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});await phone.waitForTimeout(120);assert.equal(await phone.locator('.hex-marks .main.down').textContent(),'5');
   await finger.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await phone.waitForTimeout(120);assert.equal(await phone.locator('.hex-marks .main.down').count(),0);assert.deepEqual(wrong,[]);
  }finally{await phone.close();}
 }
}
