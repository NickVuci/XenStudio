// Practising a piece on a real HexBoard (src/practice.mjs): step by step the board waits for the right keys, and in time the
// piece plays without what is to be played and says how it went. What a press is worth has its tests in XenCore.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {plugIn,shownBy} from './support/hexboard.mjs';

// Two voices in 31edo from 220 Hz, a beat of half a second: 0 5 10 13 over -31, -26, and a chord of both at the end.
const ROOT=220,LOW=[[0,4,-31],[4,2,-26],[6,2,-21]],HIGH=[[0,2,0],[2,2,5],[4,2,10],[6,2,13]];
const piece='#tonnetz='+encodeURIComponent(JSON.stringify([3,31,'2/1',ROOT,120,Array.from({length:31},(_,i)=>[i,String(i)]),[['Left',LOW],['Right',HIGH]]]));
const hz=step=>ROOT*2**(step/31);
const listen=()=>{window.heard=[];const start=OscillatorNode.prototype.start;OscillatorNode.prototype.start=function(at,...more){window.heard.push([this.frequency.value,at??0]);return start.call(this,at,...more);};};
/** Someone who looks at the lights and presses what is bright in a colour, `late` by some milliseconds, for as long as it lasts. */
const helper=()=>{
 const centre=n=>{const r=n.querySelector('polygon').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];};
 window.lit=kind=>{const keys=[...document.querySelectorAll('.hex-key')].map(k=>[Number(k.dataset.key),centre(k)]);return [...document.querySelectorAll('.hex-marks .main.'+kind)].map(m=>{const [x,y]=centre(m);return keys.find(([,c])=>Math.hypot(c[0]-x,c[1]-y)<2)[0];});};
 window.follow=({late=0,skip=[]}={})=>{let n=0,on=true;const down=new Set(),tick=()=>{if(!on)return;for(const k of window.lit('now'))if(!down.has(k)){down.add(k);if(skip.includes(++n))continue;setTimeout(()=>{window.hexBoard.key(k);setTimeout(()=>{window.hexBoard.key(k,false);down.delete(k);},300);},late);}requestAnimationFrame(tick);};tick();window.enough=()=>{on=false;};};
};

export async function verifyPractice(browser,url){
 const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true}),page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 for(const script of [plugIn,listen,helper])await page.addInitScript(script);
 const q=id=>page.locator('#'+id),bar=q('practice'),press=name=>bar.getByRole('button',{name,exact:true}).click(),pause=(ms=200)=>page.waitForTimeout(ms),lit=kind=>page.evaluate(k=>window.lit(k),kind),names=async kind=>(await page.locator('.hex-marks .main.'+kind).allTextContents()).map(Number).sort((a,b)=>a-b).join(' ');
 const key=(index,down=true)=>page.evaluate(([i,d])=>window.hexBoard.key(i,d),[index,down]),knob=what=>page.evaluate(w=>window.hexBoard.knob(w),what),lights=()=>page.evaluate(()=>window.hexBoard.lights.map(l=>({...l}))),where=()=>bar.locator('.pr-where').textContent(),said=()=>bar.locator('.pr-said').textContent(),outcome=()=>bar.locator('.pr-outcome').textContent(),moment=()=>q('position').textContent();
 const over=async()=>{await bar.locator('.pr-outcome').filter({hasText:'%'}).waitFor({timeout:30000});await page.evaluate(()=>window.enough?.());return outcome();};
 try{
  // There is nothing to practise in an empty piece.
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();await q('practice-toggle').click();assert.equal(await q('status').textContent(),'Open or draw a piece to practise it.');assert.equal(await bar.isVisible(),false);
  // The piece, with the plain sound of a track, whose pitch can be read.
  await page.goto('about:blank');await page.goto(url+piece);await page.locator('.event').first().waitFor({state:'attached'});await pause(500);
  const download=page.waitForEvent('download');await q('save').click();const song=JSON.parse(await readFile(await (await download).path(),'utf8'));delete song.sound;for(const t of song.tracks)delete t.instrument;const file=JSON.stringify(song),load=async()=>{await q('file').setInputFiles({name:'piece.json',mimeType:'application/json',buffer:Buffer.from(file)});await q('status').filter({hasText:'Project loaded.'}).waitFor();await pause(500);};await load();

  // Step by step: it opens with the HexBoard, and is ready to be played.
  await q('practice-toggle').click();await pause(400);assert.ok(await q('hex-board').isVisible());assert.equal(await q('play').isVisible(),false,'the bar is in place of the other one');await page.getByRole('button',{name:'Connect a HexBoard'}).click();await q('status').filter({hasText:'The HexBoard is connected.'}).waitFor();await page.mouse.move(700,14);await pause(400);
  assert.equal(await where(),'Bar 1 · Step 1 of 4');assert.equal(await names('now'),'0 0');assert.equal(await names('part'),'5','the next one is dim');
  // On the real board those keys have the colours of their tracks, bright and dim. Every other light is that of the tuning.
  const due=await lit('now'),[next]=await lit('part'),now=await lights();for(const k of due)assert.ok(Math.max(...shownBy(now[k]))>200);assert.ok(Math.max(...shownBy(now[next]))<100);
  await press('None');await pause();const plain=await lights();now.forEach((l,i)=>{if(![...due,next].includes(i))assert.deepEqual(l,plain[i]);else assert.notDeepEqual(l,plain[i]);});assert.equal(await page.locator('.hex-marks .main').count(),0);await press('Now');await pause();assert.equal(await names('part'),'');await press('Now and next');await pause();
  // One of two keys is not enough. A wrong one is red, says so and holds it up until it is let go.
  await key(due[0]);await pause();assert.equal(await said(),'And the rest of the chord');assert.equal((await lit('now')).length,1);assert.deepEqual(shownBy((await lights())[due[0]]),[255,255,255]);
  const stray=await page.evaluate(used=>[...document.querySelectorAll('.hex-key')].map(k=>Number(k.dataset.key)).find(k=>!used.includes(k)),[...due,next]);await key(stray);await pause();assert.equal(await said(),'Wrong key');assert.deepEqual(await lit('wrong'),[stray]);const [r,g,b]=shownBy((await lights())[stray]);assert.ok(r>200&&g<60&&b<60);
  await key(due[1]);await pause();assert.equal(await where(),'Bar 1 · Step 1 of 4');await key(stray,false);await pause();assert.equal(await where(),'Bar 1 · Step 2 of 4');assert.equal(await moment(),'0.50 s','the playhead is at it');assert.deepEqual(await lights().then(l=>l[stray]),plain[stray]);for(const k of due)await key(k,false);
  assert.equal(await page.locator('#canvas .pr-near').count(),2,'the notes on the roll say how it went');
  // The knob goes through the steps, and plays what is due.
  await knob('down');await pause();assert.equal(await where(),'Bar 1 · Step 3 of 4');assert.equal(await names('now'),'5 10');await knob('up');await pause();assert.equal(await where(),'Bar 1 · Step 2 of 4');await page.evaluate(()=>{window.heard.length=0;});await knob('press');await pause(300);const played=await page.evaluate(()=>window.heard.map(h=>h[0]));assert.ok(played.some(f=>Math.abs(f-hz(5))<.5),String(played));
  await page.evaluate(()=>window.follow());assert.match(await over(),/^75% 3 steps of 4 at the first try · 1 wrong key/);assert.equal(await bar.locator('.grade').textContent(),'C');
  await pause(1700);assert.equal(await names('now'),'0 0','it is ready again');assert.ok(await bar.locator('.pr-outcome').isVisible(),'and still says how it went');

  // One hand: the other one's notes step back, and are nobody's to play.
  await press('Left');await pause();assert.equal(await where(),'Bar 1 · Step 1 of 4');assert.equal(await names('now'),'0');assert.equal(await page.locator('#canvas .pr-rest').count(),3);await press('Right');await pause();assert.equal(await bar.getByRole('button',{name:'Right',exact:true}).getAttribute('aria-pressed'),'true','one is always left');

  // In time: after four clicks the left hand is played by the piece, and the right one is not.
  await press('In time');assert.equal(await bar.getByLabel('Speed',{exact:true}).last().textContent(),'70%');for(let i=0;i<6;i++)await press('Faster');await page.evaluate(()=>{window.heard.length=0;});await press('Start');await page.waitForFunction(()=>/^In \d/.test(document.querySelector('.pr-where').textContent));
  await bar.locator('.pr-outcome').filter({hasText:'%'}).waitFor({timeout:30000});const all=await page.evaluate(()=>window.heard),clicks=all.filter(([f])=>f===880||f===1320),notes=all.filter(([f])=>f!==880&&f!==1320),times=clicks.map(c=>c[1]);
  assert.equal(clicks.length,8);assert.deepEqual(clicks.map(c=>c[0]===1320),[true,false,false,false,true,false,false,false]);for(let i=1;i<8;i++)assert.ok(Math.abs(times[i]-times[i-1]-.5)<.002,'a click each half second');
  for(const s of LOW)assert.ok(notes.some(([f,at])=>Math.abs(f-hz(s[2]))<.5&&Math.abs(at-times[4]-s[0]/4)<.03),'it plays '+s);for(const s of HIGH)assert.ok(!notes.some(([f])=>Math.abs(f-hz(s[2]))<.5),'and not '+s);
  // Nobody played.
  assert.match(await outcome(),/^0% 0 notes of 4/);assert.equal(await page.locator('#canvas .pr-missed').count(),4);assert.ok(await bar.getByRole('button',{name:'Slower: 85%'}).isVisible());
  // Someone who plays along with the lights, but for one note.
  await page.evaluate(()=>window.follow({skip:[3]}));await press('Again');const good=await over();assert.match(good,/3 notes of 4/);assert.match(good,/late on average|on time/);assert.ok(Number.parseInt(good)>=55&&Number.parseInt(good)<=75,good);assert.equal(await page.locator('#canvas .pr-missed').count(),1);
  await page.evaluate(()=>window.follow());await press('Again');const best=await over();assert.match(best,/4 notes of 4.*your best/);assert.equal(await moment(),'0.00 s');
  // Slower, everything is as much longer. It can be stopped, by the knob too, and the knob sets the speed.
  await knob('down');assert.equal(await bar.getByLabel('Speed',{exact:true}).last().textContent(),'105%');for(let i=0;i<11;i++)await knob('up');assert.equal(await bar.getByLabel('Speed',{exact:true}).last().textContent(),'50%');
  await page.evaluate(()=>{window.heard.length=0;});await knob('press');await page.waitForFunction(()=>window.heard.filter(([f])=>f===880||f===1320).length>=3);const slow=(await page.evaluate(()=>window.heard)).filter(([f])=>f===880||f===1320).map(c=>c[1]);assert.ok(Math.abs(slow[1]-slow[0]-1)<.002);await knob('press');await pause();assert.equal(await bar.getByRole('button',{name:'Start',exact:true}).count(),1);

  // Selected notes are what is practised, and the rest is shaded.
  await press('Step by step');const box=n=>page.locator('#canvas .xenroll-notes [data-event-id]').nth(n).boundingBox(),ids=await page.locator('#canvas .xenroll-notes [data-event-id]').count();assert.equal(ids,7);assert.ok(await bar.getByRole('button',{name:'Selected notes'}).isDisabled());
  const spots=(await Promise.all(Array.from({length:7},(_,i)=>box(i)))).sort((a,c)=>a.x-c.x);await page.mouse.click(spots[3].x+spots[3].width/2,spots[3].y+spots[3].height/2);await page.keyboard.down('Shift');await page.mouse.click(spots[5].x+spots[5].width/2,spots[5].y+spots[5].height/2);await page.keyboard.up('Shift');await press('Selected notes');await pause();
  assert.match(await where(),/Step 1 of 2/);assert.ok(await page.locator('#canvas .pr-out').count()>=1);assert.equal(await page.locator('#canvas .pr-rest').count(),5);await press('Whole piece');await pause();assert.equal(await page.locator('#canvas .pr-out').count(),0);

  // An edit begins it again. Another piece ends it, and so does Done: everything is as it was.
  await q('canvas').focus();await page.keyboard.press('Control+z');await pause(300);assert.match(await where(),/Step 1 of/);await press('Done');await pause(300);assert.equal(await bar.isVisible(),false);assert.ok(await q('play').isVisible());assert.equal(await page.locator('#canvas :is(.pr-rest,.pr-right,.pr-near,.pr-missed)').count(),0);assert.ok(await page.locator('.hex-marks .main.part').count()>0,'the board shows the piece again');
  await q('practice-toggle').click();await pause(300);assert.equal(await bar.getByRole('button',{name:'Step by step'}).getAttribute('aria-pressed'),'true','it remembers how');await load();assert.equal(await bar.isVisible(),false);assert.deepEqual(errors,[]);
 }finally{await context.close();}

 // On a phone it is in the More menu, the options fold away, and fingers on the picture play it.
 const phone=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true}),wrong=[];phone.setDefaultTimeout(12000);phone.on('pageerror',e=>wrong.push(e.message));
 try{
  await phone.addInitScript(helper);await phone.goto(url+piece);await phone.locator('.event').first().waitFor({state:'attached'});await phone.waitForTimeout(400);await phone.tap('#more-menu-tab');await phone.tap('#practice-phone');await phone.waitForTimeout(500);
  const bar=phone.locator('#practice'),sound=phone.locator('#enable-sound');if(await sound.isVisible())await sound.tap();assert.ok(await bar.isVisible());assert.equal(await bar.getByRole('button',{name:'Now and next'}).isVisible(),false);await bar.getByRole('button',{name:'Options'}).tap();assert.ok(await bar.getByRole('button',{name:'Now and next'}).isVisible());await bar.getByRole('button',{name:'Left',exact:true}).tap();await bar.getByRole('button',{name:'Options'}).tap();await phone.waitForTimeout(300);
  assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth),390);for(const step of ['1','2','3']){assert.match(await bar.locator('.pr-where').textContent(),new RegExp('Step '+step+' of 4'));const r=await phone.locator('.hex-marks .main.now polygon').boundingBox();await phone.touchscreen.tap(r.x+r.width/2,r.y+r.height/2);await phone.waitForTimeout(250);}
  assert.deepEqual(wrong,[]);
 }finally{await phone.close();}
}
