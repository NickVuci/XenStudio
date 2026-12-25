// Entering chords on a phone (src/chord-tool.mjs): the menu folds away once a chord is chosen, a tap adds it, and a chord
// that is there changes by name or by interval. The chords and the edit itself have their tests in XenCore.
import assert from 'node:assert/strict';

// One chord of 31edo and its bass: 4:5:6 is 0 10 18, 10:12:15 0 8 18, 6:7:9 0 7 18, and 11/8 is 14 steps.
const song=JSON.stringify([2,31,'2/1',220,100,[[4,0,0,10,18]]]);

export async function verifyChordTool(browser,url){
 for(const [width,height] of [[402,712],[320,592]]){
  const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  const q=id=>page.locator('#'+id),menu=q('chords'),line=menu.locator('.line'),change=q('chord-change'),pause=()=>page.waitForTimeout(120);
  const rect=async l=>{const b=await l.boundingBox();return b&&[b.x,b.y,b.width,b.height].map(Math.round);};
  const pick=async name=>{await menu.getByRole('button',{name,exact:true}).tap();await pause();},kind=name=>menu.getByRole('tab',{name}).tap();
  const folded=async()=>await menu.getAttribute('data-folded')==='true',says=()=>line.innerText().then(t=>t.replace(/\s+/g,' ').trim());
  const tool=async name=>{await q('draw-tool').tap();await page.locator('[data-tool='+name+']').tap();await pause();};
  /** The chords of the track in steps over their lowest note, from left to right. Its notes are drawn in one color. */
  const chords=()=>page.evaluate(()=>{
   const lines=[...document.querySelectorAll('#canvas .event:not(.other-track)')].map(e=>e.getBoundingClientRect()),box=document.querySelector('#canvas').getBoundingClientRect(),by=new Map();
   const guides=[...new Set([...document.querySelectorAll('#canvas .tonal-guide,#canvas .pitch-guide')].map(g=>g.getBoundingClientRect().y))].sort((a,b)=>b-a),gaps=guides.slice(1).map((y,i)=>guides[i]-y).sort((a,b)=>a-b),step=gaps[gaps.length>>1];
   for(const r of lines){const k=Math.round(r.left-box.left);if(!by.has(k))by.set(k,[]);by.get(k).push(r.y+r.height/2);}
   return [...by].sort((a,b)=>a[0]-b[0]).map(([,ys])=>{ys.sort((a,b)=>b-a);return ys.map(y=>Math.round((ys[0]-y)/step)).join(' ');});
  });
  const at=async(across,down)=>{const r=await q('canvas').boundingBox();return [r.x+60+(r.width-70)*across,r.y+r.height*down];},tap=async(...p)=>{await page.touchscreen.tap(...await at(...p));await page.waitForTimeout(220);};
  try{
   await page.goto(url+'#tonnetz='+encodeURIComponent(song));await page.locator('.event').first().waitFor({state:'attached'});
   await page.locator('.track-title').nth(1).tap();await pause();if(await q('phone-card').count())await page.locator('#phone-card .card-close').tap();
   const lock=page.locator('#pitch-list [data-action=snap]').first();if(await lock.getAttribute('aria-pressed')==='false')await lock.tap();
   const row=await rect(q('systems')),bar=await rect(page.locator('.roll-controls'));
   assert.deepEqual(await chords(),['0 10 18']);
   await tool('chord');assert.equal(await q('draw-tool').getAttribute('aria-label'),'Draw · Chord');
   // The menu is in reach, over the notes. It changes nothing else: the bars keep their place.
   assert.equal(await folded(),false);assert.equal(await says(),'Tap the notes to add 4:5:6');assert.deepEqual([await rect(q('systems')),await rect(page.locator('.roll-controls'))],[row,bar]);
   for(const name of ['Triads','Sevenths','Open','Bigger','Build']){
    await kind(name);for(const b of await menu.locator('button').all()){const r=await b.boundingBox();assert.ok(r.x>=0&&r.x+r.width<=width+.5&&r.y+r.height<=height&&r.height>=29.5&&r.width>=34,name+' '+await b.innerText()+' '+JSON.stringify(r));}
   }
   assert.equal(await menu.locator('.intervals [aria-pressed=true]').allInnerTexts().then(t=>t.join(' ')),'5/4 3/2');
   // Choosing one folds the menu, and then nothing lies over the roll.
   await kind('Triads');await pick('10:12:15 Minor');assert.ok(await folded());assert.equal(await says(),'Tap the notes to add 10:12:15');
   const roll=await rect(q('canvas')),strip=await rect(line);assert.ok(roll[1]+roll[3]<=strip[1]+1,'the line is under the roll: '+roll+' / '+strip);assert.deepEqual(await rect(q('systems')),row);
   assert.deepEqual(await chords(),['0 10 18'],'choosing adds nothing');
   // A tap adds it, as one step to undo. The line stays, and Change is at the new chord.
   await tap(.72,.6);assert.deepEqual(await chords(),['0 10 18','0 8 18']);assert.ok(await folded());assert.equal(await page.locator('.event.selected').count(),0);assert.ok(await change.isVisible());
   assert.match(await q('undo').getAttribute('aria-label'),/Add 10:12:15/);await q('undo').tap();await pause();assert.deepEqual(await chords(),['0 10 18']);assert.equal(await change.count(),0);
   await q('redo').tap();await pause();assert.deepEqual(await chords(),['0 10 18','0 8 18']);
   // A tap on a note chooses its chord. The menu stays folded until the line is tapped.
   const second=()=>page.evaluate(()=>{const r=[...document.querySelectorAll('#canvas .event:not(.other-track)')].map(e=>e.getBoundingClientRect()),left=Math.max(...r.map(x=>x.left)),n=r.filter(x=>Math.abs(x.left-left)<2).sort((a,b)=>b.y-a.y)[0];return [n.x+n.width/2,n.y+n.height/2];});
   await page.touchscreen.tap(...await second());await page.waitForTimeout(220);assert.equal(await page.locator('.event.selected').count(),3);assert.ok(await folded());assert.equal(await says(),'Change this chord 10:12:15');
   const home=await second();await line.tap();await pause();assert.equal(await folded(),false);assert.ok((await second())[1]<(await rect(menu))[1],'its lowest note is above the menu');
   await pick('6:7:9 Subminor');assert.ok(await folded());assert.deepEqual(await chords(),['0 10 18','0 7 18']);assert.equal(await page.locator('.event.selected').count(),3);assert.equal(await says(),'Change this chord 6:7:9');
   assert.ok(Math.abs((await second())[1]-home[1])<2,'the notes go back to where they were');
   // Build stays open: 11/8 goes in and out, each as one step.
   await line.tap();await kind('Build');await pick('11/8');assert.equal(await folded(),false);assert.equal(await says(),'Change this chord your chord');assert.equal(await page.locator('.event.selected').count(),4);
   assert.ok((await second())[1]<(await rect(menu))[1]);await pick('11/8');assert.equal(await says(),'Change this chord 6:7:9');await pick('11/8');await line.tap();await pause();
   assert.deepEqual(await chords(),['0 10 18','0 7 14 18']);await q('undo').tap();await pause();assert.deepEqual(await chords(),['0 10 18','0 7 18']);assert.equal(await says(),'Change this chord 6:7:9');
   // A finger that rests carries the root, with the others drawn beside it. It is one step too. Sliding around the circle puts a step in.
   await page.locator('[data-key=done]').tap();for(let i=0;i<4;i++)await q('undo').tap();await pause();assert.deepEqual(await chords(),['0 10 18']);assert.ok(await q('undo').isDisabled(),'one step for each');
   const fingers=await page.context().newCDPSession(page),finger=(type,...p)=>fingers.send('Input.dispatchTouchEvent',{type,touchPoints:p.length?[{x:p[0],y:p[1]}]:[]});
   const [x,y]=await at(.72,.7);await finger('touchStart',x,y);await page.waitForTimeout(600);for(let i=1;i<=5;i++){await finger('touchMove',x,y-i*4);await page.waitForTimeout(25);}
   const size=await page.locator('.chord-ghost').count();assert.ok(size>=2,'the other notes go along: '+size);await finger('touchEnd');await page.waitForTimeout(250);
   assert.equal(await page.locator('.chord-ghost').count(),0);assert.deepEqual(await chords(),['0 10 18','0 7 18']);
   await change.tap();await pause();assert.equal(await folded(),false);await kind('Build');
   const round=await menu.locator('.circle svg').boundingBox(),radius=Math.min(round.width,round.height)*.42,step=k=>[round.x+round.width/2+radius*Math.sin(2*Math.PI*k/31),round.y+round.height/2-radius*Math.cos(2*Math.PI*k/31)];
   await finger('touchStart',...step(23));for(const k of [24,25])await finger('touchMove',...step(k));assert.equal(await menu.locator('.big').textContent(),'25\\31');assert.equal(await menu.locator('.small').textContent(),'7/4');await finger('touchEnd');await pause();
   assert.equal(await says(),'Change this chord 6:7:9:7/4');await line.tap();await pause();assert.deepEqual(await chords(),['0 10 18','0 7 18 25']);
   // On another track there is nothing to change.
   await page.locator('[data-key=done]').tap();await tap(.05,.12);if(await page.locator('.event.selected').count())await page.locator('[data-key=done]').tap();await page.locator('.track-title').nth(0).tap();await pause();assert.equal(await change.count(),0);await page.locator('.track-title').nth(1).tap();await pause();
   while(!await q('undo').isDisabled())await q('undo').tap();
   // The full view has it too, and another tool puts it away with all it had.
   await q('focus-canvas').tap();await pause();const full=await rect(q('canvas')),below=await rect(line);assert.ok(full[1]+full[3]<=below[1]+1);await q('exit-focus').tap();
   const last=await says();await q('erase').tap();await pause();assert.equal(await menu.count(),0);await q('erase').tap();await pause();assert.ok(await folded(),'Erase comes back to the chord');assert.equal(await says(),last);
   await tool('note');assert.equal(await menu.count(),0);assert.equal(await change.count(),0);assert.deepEqual(await rect(q('systems')),row);
   // A wider page has no chords, also when it becomes wider with them on.
   await tool('chord');await page.setViewportSize({width:900,height:712});await pause();assert.equal(await menu.count(),0);
   await q('draw-tool').click();assert.ok(await page.locator('[data-tool=chord]').isHidden());await page.keyboard.press('Escape');
   assert.deepEqual(errors,[]);
  }catch(e){e.message='Chords at '+width+' px: '+e.message;throw e;}finally{await page.close();}
 }
}
