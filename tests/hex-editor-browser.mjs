import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {plugIn} from './support/hexboard.mjs';

// A 31-EDO source gives the 19-note meantone example from Temperament Lab
// exactly. The layout can change independently of the track's tuning.
const song='#tonnetz='+encodeURIComponent(JSON.stringify([2,31,'2/1',220,100,[[4,0,0,10,18],[4,0,13,23,0]]]));
export async function verifyHexEditor(browser,url){
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true}),errors=[];
 page.setDefaultTimeout(15000);
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.addInitScript(plugIn);
 await page.addInitScript(()=>{
  window.heard=[];const start=OscillatorNode.prototype.start;
  OscillatorNode.prototype.start=function(...args){window.heard.push(this.frequency.value);return start.apply(this,args);};
 });
 const q=selector=>page.locator(selector),editor=q('#hex-editor'),field=name=>editor.locator('[name='+name+']');
 const map=where=>q(where+' .hex-key').evaluateAll(keys=>keys.map(k=>[Number(k.dataset.key),Number(k.dataset.step),Number(k.dataset.period)]));
 const preview=()=>map('#hx-picture'),live=()=>map('#hex-board');
 const boardButton=name=>q('#hex-board').getByRole('button',{name,exact:true});
 const download=async selector=>{
  const done=page.waitForEvent('download');await q(selector).click();
  return JSON.parse(await readFile(await (await done).path(),'utf8'));
 };
 const summary=q('#hx-advanced > summary');
 const open=async()=>{
  await q('.hex-edit').click();
  await editor.waitFor();
  assert.ok(await field('style').isHidden());
  assert.ok(await q('#hx-export').isEnabled());
  await summary.click();
  await field('style').waitFor();
 };
 try{
  await page.goto(url+song);await q('.event').first().waitFor({state:'attached'});
  // Use the reference sine for a direct frequency measurement.
  const plain=await download('#save');delete plain.sound;for(const track of plain.tracks)delete track.instrument;
  await q('#file').setInputFiles({name:'layout.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(plain))});
  await q('#status').filter({hasText:'Project loaded.'}).waitFor();
  await q('#hex-toggle').click();await q('#hex-board .hex-key').first().waitFor();
  const before=await live();await open();
  assert.equal(await field('style').inputValue(),'current');assert.deepEqual(await preview(),before);
  await field('style').selectOption('compressed');
  await field('filter').selectOption('2');assert.equal(await field('target').locator('option[value="8"]').count(),0);
  await field('target').selectOption('19');await field('mode').selectOption('1');
  await field('style').selectOption('bosanquet');await field('rotation').selectOption('0');
  await field('center').fill('65');await field('register').fill('1');
  await field('column').fill('2');await field('row').fill('-3');
  await field('showPeriodLabels').check();
  const aligned=await preview();
  assert.equal(aligned.length,133);assert.equal(await q('#hx-picture .hex-period').count(),133);
  assert.equal(await field('copyPeriodStep').inputValue(),'0');assert.ok(await field('copyPeriodStep').isDisabled());
  const periods=list=>[13,4].map(index=>list.find(([i])=>i===index)[2]);
  assert.deepEqual(periods(aligned),[0,0]);
  await field('registerAlignment').selectOption('manual');await field('copyPeriodStep').selectOption('1');
  assert.deepEqual(periods(await preview()),[1,2]);
  await field('registerAlignment').selectOption('scale');await q('#hx-reverse').click();assert.deepEqual(await preview(),aligned);
  await field('row').fill('0');await field('column').fill('1');
  assert.ok(await q('#hx-picture .conflict').count()>0);assert.ok(await q('#hx-export').isDisabled());assert.ok(await q('#hx-apply').isDisabled());
  await field('column').fill('0');assert.match(await q('#hx-warning').textContent(),/at least one/);
  await q('#hx-auto').click();assert.deepEqual(await preview(),aligned);assert.equal(await q('#hx-warning').textContent(),'');
  await field('offset').selectOption('3');assert.deepEqual(await preview(),aligned);
  await field('deviceRotation').selectOption('3');assert.deepEqual(await preview(),aligned);

  await summary.click();
  assert.ok(await field('style').isHidden());
  assert.deepEqual(await preview(),aligned);
  await summary.press('Enter');
  assert.equal(await field('offset').inputValue(),'3');
  await summary.click();
  const file=await download('#hx-export'),{tuning,scales,layouts}=file.tuningBundle;
  assert.equal(file.format,'hexboard.tuningBundle.v2');assert.equal(tuning.referenceHz,220);
  assert.equal(tuning.cycleLength,19);assert.equal(tuning.cents.at(-1),1200);
  assert.equal(layouts[0].deviceRotationSteps,3);
  const buttons=layouts[0].buttonOverrides;assert.equal(buttons.length,140);
  assert.equal(buttons.filter(b=>b.role==='command').length,7);assert.equal(scales[1].includedDegrees.length,19);
  for(const [index,step,period] of aligned){
   const button=buttons[index],d=button.stepsFromC-period*19;
   assert.equal(button.role,'note');assert.ok(d>=0&&d<19);
   assert.ok(Math.abs(period*1200+(d?tuning.cents[d-1]:0)-step*1200/31)<.001);
  }
  assert.deepEqual(await live(),before,'downloading leaves the playable board alone');
  await q('#hx-apply').click();await editor.waitFor({state:'hidden'});assert.deepEqual(await live(),aligned);
  assert.equal((await download('#save')).hexboard,undefined,'the session layout does not rewrite the song');
  await q('#hex-board').getByRole('button',{name:'Connect a HexBoard'}).click();
  await q('#hex-toggle[data-connected=true]').waitFor();
  const hz=await page.evaluate(()=>{window.heard.length=0;window.hexBoard.key(4);window.hexBoard.key(4,false);return window.heard;});
  assert.ok(Math.abs(1200*Math.log2(Math.min(...hz)/220)-tuning.cents[12])<.01,'physical key 4 plays the exported register '+JSON.stringify({hz,expected:tuning.cents[12]}));
  for(const name of ['Flip horizontally','Flip vertically']){
   const flip=boardButton(name);
   await flip.click();assert.equal(await flip.getAttribute('aria-pressed'),'true');
   const mirrored=await live();assert.notDeepEqual(mirrored,aligned);
   await open();assert.deepEqual(await preview(),mirrored);
   assert.equal(await editor.getByRole('checkbox',{name:/flip/i}).count(),0);
   await q('#hx-close').click();
   await flip.click();assert.equal(await flip.getAttribute('aria-pressed'),'false');
   assert.deepEqual(await live(),aligned);
  }
  await open();
  await field('register').fill('-4');
  await q('#hx-apply').click();
  const low=await live(),missed=await q('.hex-missing').textContent();
  await boardButton('Fit the board to the music').click();
  const fitted=await live();
  assert.notDeepEqual(fitted,low);
  assert.notEqual(await q('.hex-missing').textContent(),missed);
  await page.setViewportSize({width:390,height:780});await q('.canvas-layout[data-hex=below]').waitFor();
  await open();assert.deepEqual(await preview(),fitted,'reopening preserves the fitted register');
  await field('periodWrapping').selectOption('off');
  assert.ok(await field('column').isHidden());const inside=(await preview()).length;
  await field('outside').check();assert.ok((await preview()).length>inside);
  await q('#hx-reset').click();assert.equal(await field('style').inputValue(),'current');
  await field('style').selectOption('manual');await field('bg').fill('0');
  assert.match(await q('#hx-warning').textContent(),/determinant/);assert.ok(await q('#hx-export').isDisabled());
  await q('#hx-reset').click();
  assert.ok(await editor.evaluate(d=>[d,d.querySelector('.hx-options')].every(el=>el.scrollWidth<=el.clientWidth)));
  await page.keyboard.press('Escape');await editor.waitFor({state:'hidden'});
  assert.deepEqual(await live(),fitted,'cancelling leaves the active map intact');
  await q('.hex-pick').selectOption('compact');assert.deepEqual(await live(),before);
  // Miracle's quick Wilson map and its generated Wilson layout differ in register.
  // The editor must open with the exact quick map.
  await page.setViewportSize({width:1440,height:900});
  // A generator strip misses these degrees at the middle tonic, regardless of register.
  const notes=[0,-48,-17,14,45],root=1200*Math.log2(220);
  const spread={...plain,music:{...plain.music,events:plain.music.events.map((event,i)=>({
   ...event,time:{kind:'seconds',start:i*.4,duration:.35},
   pitch:{kind:'absolute',knots:[{offsetSeconds:0,pitch:root+notes[i%notes.length]*1200/31}]}
  }))}};
  await q('#file').setInputFiles({name:'tonic-fit.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(spread))});
  await q('#status').filter({hasText:'Project loaded.'}).waitFor();
  await open();
  await field('target').waitFor({state:'hidden'});
  await field('style').selectOption('period');
  await field('target').selectOption('19');
  await field('mode').selectOption('0');
  await field('periodWrapping').selectOption('off');
  await field('center').fill('65');
  await field('register').fill('0');
  await q('#hx-apply').click();
  assert.match(await q('.hex-missing').textContent(),/no key/);
  await boardButton('Fit the board to the music').click();
  assert.equal(await q('.hex-missing').textContent(),'All notes have a key');
  await open();
  assert.notEqual(await field('center').inputValue(),'65');
  assert.deepEqual(await preview(),await live());
  const fittedExport=await download('#hx-export');
  assert.equal(String(fittedExport.tuningBundle.layouts[0].centerButton),await field('center').inputValue());
  await q('#hx-close').click();
  await q('#new-project').click();
  await q('#add-tuning').click();
  await q('#new-pitch [data-family=temperament]').click();
  await q('#reference-editor [name=preset]').selectOption('miracle');
  await q('#reference-editor .instrument-primary').click();
  await q('.hex-pick').locator('option[value=wilson]').waitFor({state:'attached'});
  await q('.hex-pick').selectOption('wilson');
  const wilson=await live();
  await open();
  assert.equal(await field('style').inputValue(),'current');
  assert.deepEqual(await preview(),wilson,'Wilson preview must match every small-board key');
  await field('style').selectOption('wilson');
  assert.notDeepEqual(await preview(),wilson,'generated Wilson is an explicit choice');
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
}
