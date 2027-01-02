// Commas: a temperament made of them, and a comma heard and put on the roll, where it drifts when just and closes when tempered.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {decodePitchDocument} from 'xencore/project';
import {realizePitchContourProject} from 'xencore/music';
import {pickTuning,openTuning} from './reveal-helper.mjs';
const near=(a,b,by,what)=>assert.ok(Math.abs(a-b)<by,`${what}: ${a} is not ${b}`),cents=r=>1200*Math.log2(r);
export async function verifyCommas(browser,url,options,shots=typeof options==='string'?options:null){
 const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const panel=page.locator('#tuning-panel'),press=name=>panel.getByRole('button',{name,exact:true}).click(),tag=()=>page.locator('#pitch-list .system-tag').first().textContent(),shot=async(p,name)=>{if(shots)await p.screenshot({path:shots+'/'+name+'.png'});};
 const saved=async()=>{const wait=page.waitForEvent('download');await page.locator('#save').click();return decodePitchDocument(await readFile(await (await wait).path(),'utf8'));};
 // The notes of each chord, from the lowest, in cents above the root.
 const chords=async()=>{const doc=await saved(),hz=doc.project.context.roots[0].hz,at=new Map();for(const e of realizePitchContourProject(doc.project).events){const k=Math.round(e.start*1000);at.set(k,[...at.get(k)??[],e.pitchCurve[0].pitch-cents(hz)]);}return [...at].sort((a,b)=>a[0]-b[0]).map(([,c])=>c.sort((a,b)=>a-b));};
 const empty=async()=>{await page.locator('#canvas').focus();await page.keyboard.press('Control+a');await page.keyboard.press('Delete');await page.waitForTimeout(80);};
 const type=async text=>{const f=panel.getByLabel('Your own commas or equal divisions');await f.fill(text);await f.press('Enter');await page.waitForTimeout(150);};
 await page.goto(url);await page.locator('#status').filter({hasText:'Ready.'}).waitFor();

 // Just, the syntonic comma's round ends a comma away. Tempered, it ends where it began, and follows to another tuning.
 await pickTuning(page,'Tempered','Meantone',{done:true});await empty();await openTuning(page);await press('Hear 81/80');
 assert.deepEqual(await panel.locator('.pump b').allTextContents(),['1/1','5/3','10/9','40/27','80/81']);assert.match(await panel.textContent(),/21\.51¢/);await shot(page,'comma-desk');
 await press('Add just to the piano roll');let all=await chords();assert.equal(all.length,9);near(all[4][0]-all[0][0],-cents(81/80),.001,'one round, just');near(all[8][0]-all[0][0],-2*cents(81/80),.001,'two rounds, just');
 await page.locator('#canvas').focus();await page.keyboard.press('Control+z');await page.waitForTimeout(100);assert.equal((await chords()).length,0,'one step to undo');
 await press('Add tempered to the piano roll');all=await chords();assert.equal(all.length,9);all[8].forEach((c,i)=>near(c,all[0][i],.001,'tempered, it comes home'));
 const [from,to]=await Promise.all(['#view-start','#view-end'].map(async id=>Number(await page.locator(id).inputValue())));assert.ok(from<=9.01&&to>=17.99,'what was added is in view: '+from+' to '+to);await shot(page,'comma-roll');await press('Back to Meantone');await press('31-EDO');await page.waitForTimeout(150);for(const c of (await chords()).flat())near(c/(1200/31),Math.round(c/(1200/31)),1e-5,'it goes along to 31');
 await page.locator('#canvas').focus();for(let i=0;i<2;i++){await page.keyboard.press('Control+z');await page.waitForTimeout(100);}assert.equal((await chords()).length,0,'one step to undo, tempered');

 // Played, each chord lights up in turn, and the other way of playing takes over.
 await openTuning(page);await press('Hear 81/80');await press('Play it just');await panel.locator('.pump .on').waitFor();assert.equal(await panel.locator('.drift .just.on').count(),1);
 await press('Play it tempered');await panel.locator('.drift .even.on').waitFor();assert.equal(await panel.locator('.drift .just.on').count(),0);assert.equal(await panel.locator('.pump .on').count(),1);await press('Back to Meantone');

 // A temperament of one's own: from commas, from commas that want another, and from two equal divisions.
 await press('Change temperament');await type('78732/78125');const name=await tag();assert.match(name,/^\d+ & \d+\[\d+\]/);assert.ok(await panel.getByRole('button',{name:'Hear 78732/78125',exact:true}).count());await shot(page,'comma-own');
 const wait=page.waitForEvent('download');await page.locator('#save').click();const file=await (await wait).path();
 await press('Done');await page.locator('#file').setInputFiles({name:'own.json',mimeType:'application/json',buffer:await readFile(file)});await page.waitForTimeout(500);assert.equal(await tag(),name,'it is the same when opened again');
 await openTuning(page);await press('Change temperament');await type('385/384');assert.match(await panel.locator('.say').textContent(),/more commas/);await shot(page,'comma-more');
 for(let i=0;i<4&&await panel.locator('.say').count();i++){await panel.locator('.say + .tunings button').first().click();await page.waitForTimeout(150);}assert.ok(await panel.getByRole('button',{name:'Hear 385/384',exact:true}).count(),'a tap or two completes it');
 await press('Change temperament');await type('81/80 128/125');assert.match(await panel.locator('.say').textContent(),/only 12-EDO/);await press('12-EDO');assert.match(await tag(),/12/);
 await panel.getByRole('tab',{name:'Tempered',exact:true}).click();if(!await panel.getByLabel('Your own commas or equal divisions').count())await press('Change temperament');await panel.getByLabel('Your own commas or equal divisions').pressSequentially('31 & 41');await press('11-limit');await page.waitForTimeout(150);assert.match(await tag(),/^(Miracle|Blackjack)/);
 await press('Change temperament');await type('3/2');assert.match(await panel.locator('.say').textContent(),/wide/i);
 assert.deepEqual(errors,[]);await page.close();

 const phone=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});phone.on('pageerror',e=>errors.push(e.message));await phone.goto(url);await phone.locator('#status').filter({hasText:'Ready.'}).waitFor({state:'attached'});
 await phone.tap('#studio-add');await phone.tap('#add-tuning');await phone.getByRole('tab',{name:'Tempered'}).tap();const change=phone.getByRole('button',{name:'Change temperament'}),side=phone.locator('#tuning-panel .side'),fits=async what=>assert.ok(await side.evaluate(e=>e.scrollWidth<=e.clientWidth+1),what+' is not cut off at the side');
 if(await change.count())await change.tap();await fits('the list');await side.evaluate(e=>{e.scrollTop=e.scrollHeight;});await shot(phone,'comma-phone-list');
 await phone.getByRole('button',{name:'Miracle',exact:true}).tap();await fits('the temperament');await shot(phone,'comma-phone-miracle');await phone.getByRole('button',{name:'Hear 225/224',exact:true}).tap();await fits('the comma');await side.evaluate(e=>{e.scrollTop=0;});await shot(phone,'comma-phone');
 await phone.getByRole('button',{name:'Play it just',exact:true}).tap();await phone.locator('.pump .on').waitFor();await phone.close();assert.deepEqual(errors,[]);
}
