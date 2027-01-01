// The chords of Miracle beside the notes (src/chord-book.mjs): choosing the temperament brings Wilson's layout and the catalogue,
// a chord lights up on the board, keys that are pressed there find their chord, and it goes into the piece. What the chords are,
// their shapes and their grades have their tests in XenCore.
import assert from 'node:assert/strict';
import {pickTuning,openTuning} from './reveal-helper.mjs';
import {readFile} from 'node:fs/promises';
import {plugIn} from './support/hexboard.mjs';

export async function verifyChordBook(browser,url){
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true}),errors=[];page.setDefaultTimeout(10000);
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.addInitScript(plugIn);
 const q=id=>page.locator('#'+id),book=q('chord-book'),pause=(ms=250)=>page.waitForTimeout(ms),rows=book.locator('.groups .book-row, .book-groups .book-row'),chosen=()=>book.locator('.book-row[aria-pressed=true] .book-name b').textContent();
 const press=name=>book.getByRole('button',{name,exact:true}).click(),lit=()=>page.locator('.hex-marks .main.chord').allTextContents().then(t=>t.sort((a,b)=>a-b).join(' ')),count=()=>book.locator('.book-count span').textContent();
 const notes=()=>page.locator('#canvas .xenroll-notes [data-event-id]').count(),key=(name,n=0)=>page.locator('.hex-key').filter({hasText:new RegExp('^'+name+'$')}).nth(n).locator('polygon');
 const saved=async()=>{const d=page.waitForEvent('download');await q('save').click();return JSON.parse(await readFile(await (await d).path(),'utf8'));};
 const cents=async()=>{const {music:{events},pitchContext:{roots:[{hz}]}}=await saved();return events.map(e=>[e.time.start??e.time.startBeat,Math.round(e.pitch.knots[0].pitch-1200*Math.log2(hz))]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);};
 const add=async scale=>{await pickTuning(page,'Tempered','Miracle',{add:true});assert.equal(await book.isVisible(),false,'the chords wait until the tuning is chosen');if(scale)await pickTuning(page,'Tempered',scale);await page.locator('#tuning-panel .done').click();await pause(600);};
 try{
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();assert.equal(await q('book-toggle').isVisible(),false,'no tuning, no chords');
  // Miracle begins as Blackjack. Its layout and its chords come without being asked for.
  await add();assert.equal(await page.locator('#pitch-list .system-tag').textContent(),'Blackjack · 72edo');assert.ok(await q('hex-board').isVisible());assert.ok(await book.isVisible());
  assert.equal(await page.locator('.hex-pick').inputValue(),'wilson');assert.deepEqual(await page.locator('.hex-pick option').allTextContents(),['Wilson','Compact','Bosanquet','In order']);
  assert.match(await page.locator('.hex-sum').innerText(),/Every step of 21 · 7\.5 octaves/);assert.deepEqual(await page.locator('.hex-along span').allTextContents(),['+1','+10','+11']);assert.equal(await page.locator('.hex-step:visible').count(),0);
  assert.ok(!(JSON.stringify(await saved())).includes('hexboard'),'a layout that nobody chose is not in the song');
  assert.deepEqual(await book.getByRole('group',{name:'Which chords'}).getByRole('button').allTextContents(),['Just 132','Tempered 807','All 939']);assert.equal(await chosen(),'4:5:6');assert.equal(await lit(),'0 7 12');

  // Another layout is in the song, and the chord is on it.
  await page.locator('.hex-pick').selectOption('compact');await pause(400);assert.deepEqual((await saved()).hexboard.layouts.tuning,{steps:21,right:-12,upRight:1,shift:0,chain:-1});assert.equal(await lit(),'0 7 12');
  // On this one a triad is easy for either hand. Each finger is on a key.
  const row=rows.first();assert.deepEqual(await row.locator('.grade').allTextContents(),['A','A','A']);
  const card=book.locator('.book-card[aria-pressed=true]');assert.equal(await card.locator('.key').count(),3);const fingers=(await card.locator('svg text').allTextContents()).map(Number);assert.ok(fingers.every(n=>n>=1&&n<=5)&&new Set(fingers).size===3);
  await press('Ratios');assert.deepEqual((await card.locator('svg text').evaluateAll(all=>all.map(t=>[...t.querySelectorAll('tspan')].map(s=>s.textContent).join('/')))).sort(),['1/1','3/2','5/4']);await press('Fingers');
  // A chord that is chosen in the list lights up, and so does its next root.
  await rows.nth(1).click();await pause();assert.equal(await chosen(),'4:5:6:7');assert.equal(await lit(),'0 7 12 17');
  await book.getByRole('group',{name:'Root'}).getByRole('button',{name:'Root: the next one'}).click();await pause();// A secor is 7 of 72 steps. A secor above the root, 4:5:6:7 is 7, 30, 49 and 65 of them, which are these steps of Blackjack.
  assert.equal(await lit(),'2 9 14 19');assert.match(await book.getByRole('group',{name:'Root'}).locator('output').textContent(),/^2 · 16\/15$/);

  // Keys that are pressed on the board find the chords that they are in, and then the one that they are.
  const near=async name=>{const all=page.locator('.hex-key').filter({hasText:new RegExp('^'+name+'$')}),n=await all.count();let best=null;for(let i=0;i<n;i++){const b=await all.nth(i).locator('polygon').boundingBox(),d=Math.hypot(b.x-300,b.y-480);if(!best||d<best.d)best={d,x:b.x+b.width/2,y:b.y+b.height/2};}return best;};
  const click=async name=>{const at=await near(name);await page.mouse.click(at.x,at.y);await pause(120);};
  await click('0');assert.equal(await lit(),'0');const one=Number.parseInt((await count()).replace(',',''));assert.match(await count(),/with 1\/1 from the board/);assert.equal(await book.locator('.book-chord:visible').count(),0,'one note is no chord');
  await click('12');const two=Number.parseInt(await count());assert.ok(two<one&&two>5,one+' '+two);await click('5');await pause();
  assert.equal(await chosen(),'10:12:15');assert.equal(await lit(),'0 5 12');assert.equal(await book.locator('.book-card').first().locator('small').textContent(),'Your keys');
  await click('5');assert.equal(Number.parseInt(await count()),two,'a key that is pressed again is let go');await click('7');assert.equal(await chosen(),'4:5:6');
  await press('Clear keys');await pause();assert.equal(await count(),'132 chords');

  // Into the piece at the playhead, which goes on behind it, and each is one step to undo.
  assert.equal(await notes(),0);await press('Add at playhead');await pause();await rows.nth(1).click();await press('Add at playhead');await pause();
  const put=await cents(),first=put.filter(n=>n[0]===0).map(n=>((n[1]%1200)+1200)%1200).sort((a,b)=>a-b);assert.deepEqual(first,[0,383,700]);assert.equal(put.length,7);assert.equal(new Set(put.map(n=>n[0])).size,2);
  await q('undo').click();await pause();assert.equal(await notes(),3);await q('undo').click();await pause();assert.equal(await notes(),0);
  // Drawn: the chord is over the note, or over the nearest root that has it.
  await press('Draw it');const canvas=await q('canvas').boundingBox();await page.mouse.move(canvas.x+150,canvas.y+300);await page.mouse.down();await page.mouse.move(canvas.x+220,canvas.y+300,{steps:4});assert.equal(await page.locator('#canvas .chord-ghost').count(),4);await page.mouse.up();await pause();
  assert.equal(await notes(),4);const four=(await cents()).map(n=>n[1]),above=four.map(c=>((c-four[0])%1200+1200)%1200);assert.equal(await page.locator('#canvas .chord-ghost').count(),0);assert.equal(new Set(above).size,4);
  await q('undo').click();await pause();assert.equal(await notes(),0,'one step');await press('Draw it');

  // Notes that are chosen on the roll say which chord they are.
  await rows.first().click();await press('Add at playhead');await pause();await rows.nth(4).click();await pause();assert.notEqual(await chosen(),'4:5:6');
  await q('canvas').focus();await page.keyboard.press('Escape');await page.keyboard.press('Control+a');await pause(300);assert.equal(await chosen(),'4:5:6');

  // Sorted by interval, with some intervals and a grade. The tempered ones, and those that Blackjack doesn't have.
  await press('Interval');assert.deepEqual((await book.locator('.book-groups summary b').allTextContents()).slice(0,4),['4:5:6','10:12:15','6:7:9','14:18:21']);
  await book.getByRole('button',{name:/^Tempered/}).click();await book.locator('.book-more-filters summary').click();await book.locator('.book-strip button').filter({hasText:/^3\/2$/}).click();await book.locator('.book-strip button').filter({hasText:/^11\/9$/}).click();const some=Number.parseInt(await count());assert.ok(some>0&&some<807);
  await press('A');await page.waitForFunction(()=>!/still to grade/.test(document.querySelector('.book-count span').textContent),null,{timeout:60000});assert.ok(Number.parseInt(await count())<some);await press('Clear');
  await press('All of Miracle');assert.ok((await book.getByRole('group',{name:'Which chords'}).getByRole('button').allTextContents()).includes('All 1250'));await press('In Blackjack');

  // A real board: three keys that are held are a chord, and its lights show the one that is chosen in the list.
  await page.getByRole('button',{name:'Connect a HexBoard'}).click();await q('status').filter({hasText:'The HexBoard is connected.'}).waitFor();
  const three=await page.evaluate(()=>['0','5','12'].map(t=>Number([...document.querySelectorAll('.hex-key')].filter(k=>k.textContent===t).at(-1).dataset.key)));
  for(const k of three)await page.evaluate(k=>window.hexBoard.key(k),k);await pause();assert.equal(await chosen(),'10:12:15');for(const k of three)await page.evaluate(k=>window.hexBoard.key(k,false),k);
  await press('Clear keys');await rows.first().click();await pause();const red=await page.evaluate(()=>window.hexBoard.lights.filter(l=>l.v>100&&l.s>100&&(l.h<6||l.h>121)).length),marked=await page.locator('.hex-marks .main.chord').count();assert.equal(red,marked);
  // The rest of the board is as bright with a chord as without one, and stays so while its keys are played.
  const lights=()=>page.evaluate(()=>window.hexBoard.lights.map(l=>[l.h,l.s,l.v].join())),keys=await page.evaluate(()=>[...document.querySelectorAll('.hex-key')].filter(k=>{const r=k.querySelector('polygon').getBoundingClientRect();return [...document.querySelectorAll('.hex-marks .main.chord polygon')].some(m=>{const b=m.getBoundingClientRect();return Math.hypot(b.x+b.width/2-r.x-r.width/2,b.y+b.height/2-r.y-r.height/2)<2;});}).map(k=>Number(k.dataset.key))),chordOn=await lights(),rest=list=>list.filter((_,i)=>!keys.includes(i));assert.equal(keys.length,marked);
  for(let i=0;i<keys.length;i++){await page.evaluate(k=>window.hexBoard.key(k),keys[i]);await pause();const now=await lights();assert.deepEqual(rest(now),rest(chordOn),'with '+(i+1)+' down');assert.notEqual(now[keys[i]],chordOn[keys[i]],'a key that is down shows');}
  for(const k of keys)await page.evaluate(k=>window.hexBoard.key(k,false),k);await pause();assert.deepEqual(await lights(),chordOn,'and it is as before');
  await q('book-toggle').click();await pause();assert.deepEqual(rest(await lights()),rest(chordOn),'without the chord');await q('book-toggle').click();await pause();

  // Closed, it stays closed. Another scale and another tuning are followed.
  await book.getByRole('button',{name:'Close the chords'}).click();assert.equal(await book.isVisible(),false);assert.equal(await lit(),'');await q('book-toggle').click();assert.ok(await book.isVisible());
  await pickTuning(page,'Tempered','Canasta',{done:true});await pause(600);
  assert.match(await book.locator('.book-head strong').textContent(),/Canasta/);assert.ok((await book.getByRole('group',{name:'Which chords'}).getByRole('button').allTextContents()).includes('All 1250'));
  await q('undo').click();await pause(500);assert.match(await book.locator('.book-head strong').textContent(),/Blackjack/);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
 // On a phone the scales are buttons, and the chords lie over the notes, above the board.
 const phone=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true}),wrong=[];phone.setDefaultTimeout(10000);phone.on('pageerror',e=>wrong.push(e.message));
 try{
  await phone.goto(url);await phone.locator('#status').filter({hasText:'Ready.'}).waitFor({state:'attached'});await phone.tap('#add-tuning');await phone.getByRole('tab',{name:'Tempered'}).tap();await phone.getByRole('button',{name:'Miracle',exact:true}).tap();
  const panel=phone.locator('#tuning-panel');assert.match(await panel.locator('.middle').textContent(),/21Blackjack/);await panel.getByRole('button',{name:'Canasta'}).tap();assert.match(await panel.locator('.middle').textContent(),/31Canasta/);await panel.getByRole('button',{name:'Blackjack'}).tap();
  await panel.getByRole('button',{name:'Done'}).tap();assert.equal(await phone.locator('#chord-book').isVisible(),false,'nothing covers the notes unasked');await phone.tap('#more-menu-tab');await phone.locator('#hex-check').check();await phone.tap('#more-menu-tab');await phone.waitForTimeout(300);await phone.tap('#book-toggle');await phone.waitForTimeout(500);
  const [over,under]=[await phone.locator('#chord-book').boundingBox(),await phone.locator('#hex-board').boundingBox()];assert.ok(over.y+over.height<=under.y+1&&over.height>180,JSON.stringify([over,under]));assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.equal(await phone.locator('.hex-marks .main.chord').count(),3);const row=phone.locator('.book-groups .book-row').nth(1);await row.tap();await phone.waitForTimeout(200);assert.equal(await phone.locator('.hex-marks .main.chord').count(),4);
  const shown=await phone.locator('.book-row[aria-pressed=true]').boundingBox();assert.ok(shown.y>=over.y,'its row can be seen');assert.deepEqual(wrong,[]);
 }finally{await phone.close();}
}

/** Where the octave is several periods, as in Pajara, the chords are whole ones: on the board, in the piece, and found again from both. */
export async function verifySplitChords(browser,url,options,shots=typeof options==='string'?options:null){
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true}),errors=[];page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const book=page.locator('#chord-book'),press=name=>book.getByRole('button',{name,exact:true}).click(),root=()=>book.getByRole('group',{name:'Root'}),mod=(a,n)=>((a%n)+n)%n,chosen=()=>book.locator('.book-word b').textContent();
 const saved=async()=>{const d=page.waitForEvent('download');await page.locator('#save').click();const {music:{events},pitchContext:{roots:[{hz}]}}=JSON.parse(await readFile(await (await d).path(),'utf8'));return events.map(e=>({at:e.time.start??e.time.startBeat,cents:e.pitch.knots[0].pitch-1200*Math.log2(hz)}));};
 const find=async name=>{const row=book.locator('.book-row').filter({has:page.locator('.book-name b',{hasText:new RegExp('^'+name+'$')})}).first();await row.click();await page.waitForTimeout(150);};
 await page.goto(url);await page.locator('#status').filter({hasText:'Ready.'}).waitFor();
 for(const [name,step,just] of [['Pajara',600,[4,5,6,7]],['Diminished (7-limit)',300,[4,5,6,7]],['Augmented (5-limit)',400,[4,5,6]]]){
  const parts=1200/step;let size=0;
  await page.locator('#canvas').focus();await page.keyboard.press('Control+a');await page.keyboard.press('Delete');
  if(name==='Pajara')await pickTuning(page,'Tempered',name,{done:true});
  else{await openTuning(page);const panel=page.locator('#tuning-panel');await panel.getByRole('button',{name:'Change temperament',exact:true}).click();if(await panel.getByRole('button',{name:'All 47 temperaments'}).count())await panel.getByRole('button',{name:'All 47 temperaments'}).click();await panel.getByRole('button',{name,exact:true}).click();await panel.getByRole('button',{name:'Done',exact:true}).click();}
  await page.waitForTimeout(500);
  // Beside the lines and on the keys, a number is one interval over the root. Only the root is gold, and only its lines are whole.
  const total=Number(/\[(\d+)\]/.exec(await page.locator('#pitch-list .system-tag').first().textContent())[1]);size=total/parts;
  const lines=await page.locator('#canvas').evaluate(()=>{const at=l=>Number(l.dataset.tonalPitch),all=[...document.querySelectorAll('#canvas .tonal-guide')];return {root:all.filter(l=>l.matches('.root-guide')).map(at),start:all.filter(l=>l.matches('.period-guide')).map(at),labels:[...new Set([...document.querySelectorAll('#canvas .degree-label')].map(l=>l.textContent))]};});
  assert.ok(lines.root.length>1&&lines.start.length>1,name);assert.ok(lines.root.every(p=>Math.abs(mod(p-lines.root[0]+1,1200)-1)<.01));
  assert.ok(lines.start.every(p=>{const over=mod(p-lines.root[0],1200);return over>1&&over<1199&&Math.abs(over/step-Math.round(over/step))<1e-6;}));assert.ok(lines.labels.some(l=>Number(l)>=size)&&lines.labels.every(l=>Number(l)<total),name+': '+lines.labels);
  if(!await page.locator('#hex-board').isVisible())await page.locator('#hex-toggle').click();await page.waitForTimeout(300);
  const keys=await page.locator('.hex-key').evaluateAll(all=>all.map(k=>({text:k.textContent,step:Number(k.dataset.step),root:k.matches('.root'),start:k.matches('.start')})));
  assert.match(await page.locator('.hex-sum').innerText(),new RegExp('Every step of '+total+' · [\\d.]+ octaves'));
  for(const k of keys){assert.equal(k.text,String(mod(k.step,total)));assert.equal(k.root,mod(k.step,total)===0);assert.equal(k.start,!k.root&&mod(k.step,size)===0);}
  // The knob shows which way round the board is. It is in view, beside the keys.
  const wheel=await page.locator('#hex-board .hex-dial').boundingBox(),frame=await page.locator('#hex-board .hex-view').boundingBox();assert.ok(wheel.x>=frame.x&&wheel.y>=frame.y&&wheel.x+wheel.width<=frame.x+frame.width&&wheel.y+wheel.height<=frame.y+frame.height,'the knob is in view');
  const middle=[wheel.x+wheel.width/2,wheel.y+wheel.height/2],nearest=await page.locator('#hex-board .hex-key polygon').evaluateAll((all,[x,y])=>Math.min(...all.map(p=>{const b=p.getBoundingClientRect();return Math.hypot(b.x+b.width/2-x,b.y+b.height/2-y)-Math.max(b.width,b.height)/2;})),middle);assert.ok(nearest>wheel.width/2,'the knob covers no key');
  if(shots)await page.screenshot({path:shots+'/number-'+name.split(' ')[0]+'.png'});
  if(!await book.isVisible())await page.locator('#book-toggle').click();await page.waitForTimeout(400);
  await press('Just '+(await book.getByRole('button',{name:/^Just \d/}).textContent()).split(' ')[1]);await book.getByRole('group',{name:'Sort by'}).getByRole('button',{name:'Notes'}).click();await page.waitForTimeout(200);
  for(const shut=book.locator('.book-groups details:not([open]) > summary');await shut.count();)await shut.first().click();
  await find(just.join(':'));assert.equal(await chosen(),just.join(':'));assert.match(await root().locator('output').textContent(),/^0 · 1\/1$/);
  const before=(await saved()).length;await press('Add at playhead');await page.waitForTimeout(150);
  // The next root is a period up. The same chord stands on it.
  await root().getByRole('button',{name:'Root: the next one'}).click();await page.waitForTimeout(150);assert.match(await root().locator('output').textContent(),new RegExp('^'+size+'( · |$)'),'the next period goes on counting');await press('Add at playhead');await page.waitForTimeout(150);
  const notes=(await saved()).slice(before),times=[...new Set(notes.map(n=>n.at))];assert.equal(times.length,2,name);
  const over=times.map(t=>notes.filter(n=>n.at===t).map(n=>mod(n.cents+.01,1200)-.01).sort((a,b)=>a-b));assert.equal(over[0].length,just.length);
  const want=just.map(n=>mod(1200*Math.log2(n/4),1200)).sort((a,b)=>a-b);over[0].forEach((c,i)=>assert.ok(Math.abs(c-want[i])<36,name+': '+c+' for '+want[i]));
  const moved=over[0].map(c=>mod(c+step+.01,1200)-.01).sort((a,b)=>a-b),down=over[0].map(c=>mod(c-step+.01,1200)-.01).sort((a,b)=>a-b);assert.ok([moved,down].some(m=>m.every((c,i)=>Math.abs(c-over[1][i])<.01)),name+': '+over[1]);
  // Another chord is chosen, and then these notes find theirs.
  await find('10:12:15');assert.equal(await chosen(),'10:12:15');const first=page.locator('#canvas .xenroll-notes [data-event-id]');assert.equal(await first.count(),just.length*2);
  await page.locator('#canvas').focus();await page.keyboard.press('Control+z');await page.waitForTimeout(150);await page.keyboard.press('Control+a');await page.waitForTimeout(300);assert.equal(await chosen(),just.join(':'),name+' is found from its notes');
  if(shots)await page.screenshot({path:shots+'/split-'+name.split(' ')[0]+'.png'});
 }
 assert.deepEqual(errors,[]);await page.close();
}
