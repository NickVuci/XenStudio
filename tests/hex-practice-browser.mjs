// Practising a piece on a real HexBoard: a file opens on the board that its scale is known by, the lights stay as they are
// until something is played, every key sounds what the roll says, and only one tab has the board. The file is like those that
// "What Blackjack can do" exports: 72edo with the 21 notes of Blackjack chosen, and names for them.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {HEX_KEYS} from 'xencore/project';
import {plugIn} from './support/hexboard.mjs';

// By place along the chain of secors, from -10 to 10. The root is a G, unlike the 220 Hz that a new tuning has.
const NAMES=['0v','1v','2v','3v','4v','5v','6v','7v','8v','9v','0','1','2','3','4','5','6','7','8','9','0^'],ROOT=196,mod=(a,n)=>((a%n)+n)%n;
const notes=NAMES.map((name,i)=>[mod(7*(i-10),72),name]).sort((a,b)=>a[0]-b[0]),schema='#tonnetz='+encodeURIComponent(JSON.stringify([3,72,'2/1',ROOT,80,notes,[['Bass',[[0,4,-72],[4,4,-65]]],['Middle',[[0,4,23],[4,4,30]]],['Top',[[0,4,42],[4,4,49]]]]]));
// Blackjack as the tuning list has it, from -7 to 13, in steps of 72edo.
const miracle=Array.from({length:21},(_,i)=>mod(7*(i-7),72)).sort((a,b)=>a-b);
// Two voices that go along rows: 3 2 1 0 9 8 7 7^ 6 5 under 6^ 5^ 4^ 5^ 6^ 5^ 4^ 4 3^ 5, in eighths and steps.
const line=list=>{let at=0;return list.map(([s,d])=>{const n=[at,d,s];at+=d;return n;});},rows='#tonnetz='+encodeURIComponent(JSON.stringify([3,72,'2/1',ROOT,80,[...notes],[['Low',line([[21,2],[14,4],[7,4],[0,2],[-9,2],[-16,4],[-23,4],[-21,4],[-30,4],[-37,2]])],['High',line([[44,4],[37,4],[30,2],[37,2],[44,4],[37,4],[30,4],[28,4],[23,2],[35,2]])]]]));
const other='#tonnetz='+encodeURIComponent(JSON.stringify([2,31,'2/1',250,100,[[4,0,0,10,18],[4,0,13,23,0]]]));
/** What sounds, and each picture that the lights make, once it has settled. */
const watch=()=>{
 window.heard=[];const make=BaseAudioContext.prototype.createOscillator;
 BaseAudioContext.prototype.createOscillator=function(){const o=make.call(this),start=o.start.bind(o);o.start=(...a)=>{window.heard.push(o.frequency.value);return start(...a);};return o;};
 window.pictures=[];const look=()=>{const now=window.hexBoard?.lights.map(l=>l.h+' '+l.s+' '+l.v).join();if(now&&now!==window.pictures.at(-1))window.pictures.push(now);requestAnimationFrame(look);};requestAnimationFrame(look);
};

export async function verifyHexPractice(browser,url){
 const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true}),errors=[];
 const tab=async(where='')=>{const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.addInitScript(plugIn);await page.addInitScript(watch);await page.goto(url+where);await page.locator('#status').filter({hasText:where?/./:'Ready.'}).waitFor({state:'attached'});await page.waitForTimeout(600);return page;};
 const connect=async page=>{await page.getByRole('button',{name:'Connect a HexBoard'}).click();await page.locator('#status').filter({hasText:'The HexBoard is connected.'}).waitFor();await page.waitForTimeout(300);};
 const has=page=>page.locator('#hex-toggle').getAttribute('data-connected'),sent=page=>page.evaluate(()=>window.hexBoard.messages.length),layout=page=>page.locator('.hex-pick').inputValue(),marked=(page,kind)=>page.locator('.hex-marks .main.'+kind).allTextContents().then(t=>t.sort().join(' '));
 const save=async page=>{const d=page.waitForEvent('download');await page.locator('#save').click();const song=JSON.parse(await readFile(await (await d).path(),'utf8'));
  // With the plain sound of a track, whose pitch can be read, as in the files of that page.
  delete song.sound;for(const t of song.tracks)delete t.instrument;return JSON.stringify(song);};
 const load=async(page,text)=>{await page.evaluate(()=>{window.pictures.splice(0,window.pictures.length-1);});await page.locator('#file').setInputFiles({name:'schema.json',mimeType:'application/json',buffer:Buffer.from(text)});await page.locator('#status').filter({hasText:'Project loaded.'}).waitFor();};
 /** Press every key of the real board. What it sounds is the step that its name says, over the root of the roll. */
 const agree=async(page,root,{steps,named})=>{
  const keys=await page.locator('.hex-key').evaluateAll(all=>all.map(k=>({index:Number(k.dataset.key),name:k.textContent,tonic:k.classList.contains('root')})));assert.equal(keys.length,133);
  const heard=await page.evaluate(async list=>{const out=[];for(const i of list){window.heard.length=0;window.hexBoard.key(i);await new Promise(r=>setTimeout(r,6));out.push(Math.min(...window.heard));window.hexBoard.key(i,false);await new Promise(r=>setTimeout(r,6));}return out;},keys.map(k=>k.index));
  for(const [i,{index,name,tonic}] of keys.entries()){const step=Math.log2(heard[i]/root)*steps,want=named(name);assert.ok(Math.abs(mod(step-want+steps/2,steps)-steps/2)<.01,'key '+index+' is called '+name+' and sounds '+heard[i]+' Hz');assert.equal(tonic,want===0);}
  await page.waitForTimeout(200);
 };
 try{
  // Miracle is chosen in one tab, which has the board. A piece that opens in another tab leaves it there until it connects.
  const one=await tab();await one.locator('#add-tuning').click();await one.locator('#new-pitch [data-family=temperament]').click();await one.locator('#reference-editor [name=preset]').selectOption('miracle');await one.locator('#reference-editor .instrument-primary').click();await one.waitForTimeout(600);await connect(one);
  assert.equal(await layout(one),'wilson');await agree(one,220,{steps:72,named:name=>miracle[name]});const two=await tab(schema);await connect(two);
  assert.equal(await has(one),'false');assert.equal(await has(two),'true');assert.match(await one.locator('#status').textContent(),/Another XenStudio tab has the HexBoard now/);
  // The lights are sent again every second and a half. Now that is up to one tab, and they are the same each time.
  const before=await sent(one),[first]=await two.evaluate(()=>window.pictures.slice(-1));await two.waitForTimeout(3400);assert.equal(await sent(one),before,'the first tab is silent');assert.equal(await two.evaluate(()=>window.pictures.at(-1)),first);
  assert.equal(await layout(two),'wilson','the piece has the board of Miracle');const file=await save(two);

  // The same as a file, in the tab that had another tuning and root. The board changes once, to what the file has.
  await connect(one);assert.equal(await has(two),'false');await load(one,file);await one.waitForTimeout(3400);assert.equal(await one.evaluate(()=>window.pictures.length),2,'the lights change once');
  assert.equal(await layout(one),'wilson');assert.equal(await one.evaluate(()=>window.hexBoard.lights.slice(0,140).filter(l=>l.v>0).length),133);await agree(one,ROOT,{steps:72,named:name=>notes.find(n=>n[1]===name)[0]});

  // The notes of the piece are what is lit, not a chord from the list, until one is chosen. The knob goes on with the piece.
  assert.ok(await one.locator('#chord-book').isVisible(),'it has the chords of Miracle too');assert.equal(await marked(one,'chord'),'');await one.mouse.move(700,20);const list=()=>one.locator('.book-count span').textContent();assert.match(await list(),/from the board/,'the list follows the keys');
  const chord=await marked(one,'now');assert.equal(chord.split(' ').length,3);await one.locator('#chord-book .book-groups .book-row').first().click();await one.waitForTimeout(200);assert.equal((await marked(one,'chord')).split(' ').length,3);
  // Other keys that are played find their chords, and leave the one that is chosen lit.
  const chosen=await marked(one,'chord'),seven=await one.evaluate(()=>[...document.querySelectorAll('.hex-key')].filter(k=>k.textContent==='7').map(k=>Number(k.dataset.key))[0]),lights=()=>one.evaluate(()=>window.hexBoard.lights.map(l=>l.h+' '+l.s+' '+l.v).join()),still=await lights();
  await one.evaluate(i=>window.hexBoard.key(i),seven);await one.waitForTimeout(150);assert.notEqual(await lights(),still);await one.evaluate(i=>window.hexBoard.key(i,false),seven);await one.waitForTimeout(150);assert.equal(await lights(),still);assert.equal(await marked(one,'chord'),chosen);
  await one.evaluate(()=>window.hexBoard.knob('down'));await one.waitForTimeout(200);assert.equal(await marked(one,'chord'),'');const next=await marked(one,'now');assert.equal(next.split(' ').length,3);assert.notEqual(next,chord);

  // Another piece in another tuning, over the first.
  const three=await tab(other),last=await save(three);await load(one,last);await one.waitForTimeout(1800);assert.equal(await one.evaluate(()=>window.pictures.length),2,'and once again');await agree(one,250,{steps:31,named:Number});

  // The keys to use follow each track along a row, so that a hand can stay where it is.
  const four=await tab(rows),places=new Map(HEX_KEYS.map(k=>[k.index,k])),keys=await (async()=>{
   await four.locator('.hex-pick').selectOption('bosanquet');await four.mouse.move(700,20);await four.waitForTimeout(400);assert.equal(await marked(four,'chord'),'','another layout brings no chord');const out=[[],[]];
   for(let i=0;i<16;i++){
    for(const {key,track} of await four.evaluate(()=>{const centre=n=>{const r=n.querySelector('polygon').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];},all=[...document.querySelectorAll('.hex-key')].map(n=>({key:Number(n.dataset.key),at:centre(n)}));return [...document.querySelectorAll('.hex-marks .main.now')].map(n=>{const [x,y]=centre(n);return {key:all.find(k=>Math.hypot(k.at[0]-x,k.at[1]-y)<2).key,track:Number(/voice-(\d)/.exec(n.style.getPropertyValue('--c'))[1])-1};});}))if(out[track].at(-1)!==key)out[track].push(key);
    await four.getByRole('button',{name:'Go to the next notes'}).click();await four.waitForTimeout(60);
   }
   return out.map(list=>list.map(i=>places.get(i)));
  })();
  assert.deepEqual(keys[0].map(k=>k.right+' '+k.up),['0 3','0 2','0 1','0 0','1 0','1 -1','1 -2','0 -3','1 -3','1 -4']);const top=keys[1].slice(0,7).map(k=>k.up-keys[1][0].up);assert.deepEqual(top,[0,-1,-2,-1,0,-1,-2]);assert.equal(new Set(keys[1].slice(0,7).map(k=>k.right)).size,1);
  assert.deepEqual(errors,[]);
 }finally{await context.close();}
}
