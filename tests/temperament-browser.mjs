// A temperament, its tuning and its scale are three choices, and a piece goes through all tunings of its temperament and comes
// back as it was.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {temperamentTunings,decodePitchDocument} from 'xencore/project';
import {realizePitchContourProject} from 'xencore/music';
import {pickTuning,openTuning} from './reveal-helper.mjs';
const near=(a,b,by,what)=>assert.ok(Math.abs(a-b)<by,`${what}: ${a} is not ${b}`);
export async function verifyTemperaments(browser,url,options,shots=typeof options==='string'?options:null){
 const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const panel=page.locator('#tuning-panel'),press=name=>panel.getByRole('button',{name,exact:true}).click(),tag=()=>page.locator('#pitch-list .system-tag').first().textContent(),shot=async(p,name)=>{if(shots)await p.screenshot({path:shots+'/'+name+'.png'});};
 const saved=async()=>{const wait=page.waitForEvent('download');await page.locator('#save').click();const text=await readFile(await (await wait).path(),'utf8');return decodePitchDocument(text);};
 const pitches=doc=>realizePitchContourProject(doc.project).events.map(e=>e.pitchCurve[0].pitch-1200*Math.log2(doc.project.context.roots[0].hz));
 await page.goto(url);await page.locator('#status').filter({hasText:'Ready.'}).waitFor();
 for(const [name,key,count,titles] of [['Miracle','miracle11',21,['31-EDO','41-EDO','Best over all intervals, with pure octaves','10-EDO','Best over all intervals, with the octave stretched or squeezed too','Pure 3/2','72-EDO']],['Meantone','septimal',12,['31-EDO','19-EDO','Pure 5/4','Best over all intervals, with pure octaves']],['Orwell','orwell11',22,['31-EDO','53-EDO','Best over all intervals, with pure octaves']],['Pajara','pajara11',6,['22-EDO','Best over all intervals, with pure octaves']]]){
  await pickTuning(page,'Tempered',name,{done:true});
  // A few notes on the lines, drawn by hand.
  await page.locator('#canvas').focus();await page.keyboard.press('Control+A');await page.keyboard.press('Delete');await page.keyboard.press('n');
  const box=await page.locator('#canvas').boundingBox();for(let i=0;i<9;i++){const x=box.x+box.width*(.12+.08*i),y=box.y+box.height*(.2+.066*i);await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+34,y,{steps:4});await page.mouse.up();}
  const first=await saved(),chain=first.project.context.collection.references[0],start=pitches(first);assert.ok(start.length>6,name+': '+start.length+' notes were drawn');
  // Where each note is, worked out here from the sizes alone.
  const tunings=temperamentTunings(key),period=t=>{const m=/^2\^\((\d+)\/(\d+)\)$/.exec(t.period);return m?1200*m[1]/m[2]:1200;},was=tunings.find(t=>t.id===(key==='miracle11'?'72-edo':'cwe')),down=chain.members.filter(x=>x.id.startsWith('g-neg-')).length;
  const places=start.map(c=>{for(let k=0;k<=count;k++)for(const s of [k,-k]){if(s<-down||s>=count-down)continue;const n=(c-s*was.cents)/period(was);if(Math.abs(n-Math.round(n))*period(was)<.05)return [s,Math.round(n)];}throw Error('a note off the scale: '+c);});
  await openTuning(page);
  for(const title of titles){
   await panel.locator('.tunings').getByRole('button',{name:title,exact:true}).click();await page.waitForTimeout(120);const t=tunings.find(t=>t.title===title),now=pitches(await saved());
   places.forEach(([k,n],i)=>near(now[i],k*t.cents+n*period(t),.01,name+' in '+title));assert.ok((await tag()).endsWith(t.divisions?' · '+t.divisions+'edo':t.label),await tag());
   assert.equal(await panel.getByRole('group',{name:/tunings/}).locator('[aria-pressed=true]').textContent(),t.label);
   if(title==='31-EDO')await shot(page,'desk-'+name);
   // Done in between, so that the notes are not simply put back to how they were.
   await press('Done');await openTuning(page);
  }
  await panel.locator('.tunings').getByRole('button',{name:was.title,exact:true}).click();await page.waitForTimeout(120);pitches(await saved()).forEach((c,i)=>near(c,start[i],.001,name+' again'));
  // One step to undo each.
  if(name==='Miracle'){
   await panel.locator('.tunings').getByRole('button',{name:'31-EDO',exact:true}).click();await press('Done');await page.locator('#canvas').focus();await page.keyboard.press('Control+z');await page.waitForTimeout(100);
   assert.ok((await tag()).endsWith(' · 72edo'));pitches(await saved()).forEach((c,i)=>near(c,start[i],.001,'undone'));await openTuning(page);
  }
 }
 // A generator of one's own, and any of the 47.
 const own=panel.getByLabel('Your own generator in cents');await pickTuning(page,'Tempered','Miracle');await own.fill('116.7');await own.press('Enter');await page.waitForTimeout(100);assert.equal(await tag(),'Blackjack');assert.match(await panel.locator('.errors').textContent(),/^116\.70¢/);
 await press('Change temperament');await press('All 47 temperaments');await press('Würschmidt (5-limit)');assert.match(await tag(),/^Würschmidt\[\d+\] · CWE$/);await page.waitForTimeout(900);await shot(page,'desk-all');
 await press('Change temperament');await press('Fewer temperaments');await press('Done');
 // The chord list follows to another temperament.
 await pickTuning(page,'Tempered','Orwell',{done:true});await page.waitForTimeout(500);if(!await page.locator('#chord-book').isVisible())await page.locator('#book-toggle').click();await page.waitForTimeout(500);assert.match(await page.locator('#chord-book .book-head').textContent(),/Chords of Orwell/);await shot(page,'desk-chords');
 // A song whose track is on the scale, not on the tuning, as the pages of the Miracle project write them, is retuned as well.
 const song=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true});song.on('dialog',d=>d.accept());await song.goto(url);await song.locator('#status').filter({hasText:'Ready.'}).waitFor();
 await pickTuning(song,'Equal','12 equal');await song.locator('#tuning-panel').getByRole('button',{name:'Root, scale and more'}).click();await song.locator('#rail-scale').selectOption({label:'Major'});await song.locator('#tuning-panel').getByRole('button',{name:'Done'}).click();
 await song.locator('#canvas').focus();await song.keyboard.press('n');const at=await song.locator('#canvas').boundingBox();await song.mouse.move(at.x+300,at.y+at.height*.41);await song.mouse.down();await song.mouse.move(at.x+380,at.y+at.height*.41,{steps:4});await song.mouse.up();
 const file=async()=>{const wait=song.waitForEvent('download');await song.locator('#save').click();return JSON.parse(await readFile(await (await wait).path(),'utf8'));},json=await file();json.tracks=[{id:'t1',name:'Bass',tuning:'scale'}];
 await song.locator('#file').setInputFiles({name:'song.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(json))});await song.waitForTimeout(600);await pickTuning(song,'Equal','5 equal');await song.waitForTimeout(200);
 const [moved]=pitches(decodePitchDocument(JSON.stringify(await file())));near(moved/240,Math.round(moved/240),1e-6,'a note on the scale goes along');await song.close();
 const phone=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});phone.on('pageerror',e=>errors.push(e.message));await phone.goto(url);await phone.locator('#status').filter({hasText:'Ready.'}).waitFor({state:'attached'});
 await phone.tap('#studio-add');await phone.tap('#add-tuning');await phone.getByRole('tab',{name:'Tempered'}).tap();await phone.getByRole('button',{name:'Miracle',exact:true}).tap();await phone.getByRole('button',{name:'31-EDO',exact:true}).tap();
 const side=phone.locator('#tuning-panel .side');assert.ok(await side.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'nothing is cut off at the side');await side.evaluate(e=>{e.scrollTop=0;});await shot(phone,'phone');await phone.getByRole('button',{name:'10-EDO',exact:true}).tap();assert.match(await phone.locator('#tuning-panel .middle').textContent(),/21.*10 pitches/);
 await phone.close();assert.deepEqual(errors,[]);await page.close();
}
