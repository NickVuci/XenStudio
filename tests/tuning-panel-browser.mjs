// The tuning panel beside the notes (phone-browser.mjs has it over them): choosing, exact values, the scale and its modes,
// undo, save and load, and tuning files.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {openTuningMore,pickTuning,setRoot} from './reveal-helper.mjs';
export async function verifyTuningPanel(browser,url){
 const page=await browser.newPage({viewport:{width:1280,height:850},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id),panel=q('tuning-panel'),summary=()=>q('tuning-rail-summary').textContent(),names=()=>page.locator('#pitch-list .system-tag').allTextContents();
 const type=async(label,text)=>{const f=panel.getByLabel(label,{exact:true});await f.fill(text);await f.press('Enter');await page.waitForTimeout(50);},degrees=()=>page.locator('#rail-degrees [aria-pressed=true]').evaluateAll(b=>b.map(x=>Number(x.dataset.degree)));
 await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
 assert.equal(await panel.count(),0);assert.equal(await summary(),'Free pitch');
 // T opens it beside the notes, and T again closes it.
 const wide=(await q('plot-shell').boundingBox()).width;
 await q('canvas').focus();await page.keyboard.press('t');const box=await panel.boundingBox();assert.ok(box.width>=360&&(await q('plot-shell').boundingBox()).width<wide-300);
 await page.keyboard.press('t');assert.equal(await panel.count(),0);assert.equal((await q('plot-shell').boundingBox()).width,wide);
 // One tap makes a tuning and turns its lock on.
 await pickTuning(page,'Equal','12 equal');await setRoot(page,261.626);assert.equal(await summary(),'12-EDO · C4');
 assert.equal(await page.locator('#pitch-list [data-action=snap]').getAttribute('aria-pressed'),'true');
 assert.ok(await page.locator('[data-axis-tick=degree]').count()>=6,'gutter shows degree labels');
 assert.equal(await page.locator('[data-axis-tick=pitch]').count(),0,'Hz labels give way to degree labels');
 assert.ok((await page.locator('[data-axis-tick=degree]').allTextContents()).some(t=>/^\d+\\12$/.test(t)),'equal steps read as i\\N');
 // Another one beside it, and Remove takes it away. 
 await pickTuning(page,'Equal','22 equal',{add:true});assert.deepEqual(await names(),['12edo','22edo']);
 assert.ok((await page.locator('[data-axis-tick=degree]').allTextContents()).some(t=>/\\22|\+1/.test(t)),'22-EDO steps are labelled');
 await openTuningMore(page);assert.equal(await q('rail-scale-section').isVisible(),false,'the scale is the main tuning’s');
 await panel.getByRole('button',{name:'Remove tuning equal-1'}).click();assert.deepEqual(await names(),['12edo']);assert.equal(await panel.locator('[aria-selected=true]').textContent(),'Equal','it can add another');
 await panel.getByRole('button',{name:'Done'}).click();
 // Scale: a named scale, then a mode change, then a degree toggle.
 await openTuningMore(page);await q('rail-scale').selectOption({label:'Major'});assert.equal((await degrees()).length,7);
 await q('rail-mode').selectOption({label:'Aeolian · LsLLsLL'});assert.deepEqual(await degrees(),[0,2,3,5,7,8,10]);
 await page.locator('#rail-degrees [data-degree="11"]').click();assert.equal((await degrees()).length,8);assert.equal(await q('rail-scale').inputValue(),'custom');
 // Another tuning carries the scale along.
 await pickTuning(page,'Equal','19 equal');assert.equal(await page.locator('#rail-degrees button').count(),19);assert.equal((await degrees()).length,8);
 await panel.getByRole('button',{name:'Period 3/1'}).click();assert.deepEqual(await names(),['19-EDT']);await panel.getByRole('button',{name:'Period 2/1'}).click();
 // Exact values under More. A bad one is refused and changes nothing.
 await pickTuning(page,'Just','5-limit');assert.equal(await page.locator('[data-axis-title=pitch]').textContent(),'Ratio');
 await openTuningMore(page);await type('Ratios','1/1 11/8 3/2');assert.deepEqual(await names(),['Just intonation · 3']);
 await panel.getByLabel('Set of ratios').selectOption({label:'Bohlen–Pierce (13, tritave)'});assert.deepEqual(await names(),['Bohlen–Pierce · 13']);assert.equal(await panel.getByLabel('Period',{exact:true}).inputValue(),'3/1');
 const before=await q('undo').getAttribute('aria-label');await type('Ratios','nonsense');assert.deepEqual(await names(),['Bohlen–Pierce · 13']);assert.equal(await q('undo').getAttribute('aria-label'),before);
 await type('Root frequency in Hz','5');assert.match(await q('status').textContent(),/between 15 and 16000/);assert.equal(await summary(),'Bohlen–Pierce · 13 · C4');
 for(let i=0;i<2;i++)await q('undo').click();assert.deepEqual(await names(),['5-limit chromatic · 12']);assert.ok(await page.locator('.tonal-guide').count()>0,'guides return after undo');
 await pickTuning(page,'Equal','19 equal');await openTuningMore(page);for(const n of [2,3])if((await degrees()).includes(n))await page.locator('#rail-degrees [data-degree="'+n+'"]').click();
 // Save, remove the main tuning, and load: everything is read from the document.
 const said=await summary();let d=page.waitForEvent('download');await q('save').press('Space');const saved=await readFile(await (await d).path(),'utf8');
 await openTuningMore(page);await panel.getByRole('button',{name:'Remove the main tuning'}).click();assert.equal(await summary(),'Free pitch');assert.equal(await q('tonal-snap-source').inputValue(),'off','CR-006: removing the last tuning restores free pitch');
 await q('file').setInputFiles({name:'tuning.json',mimeType:'application/json',buffer:Buffer.from(saved)});await q('status').filter({hasText:'Project loaded.'}).waitFor();
 assert.equal(await summary(),said);assert.ok(await page.locator('.tonal-guide').count()>0,'the loaded tuning is shown');
 // Between a phone and a wide window it lies over the notes, and a tap on them closes it and draws nothing.
 await page.setViewportSize({width:820,height:800});await pickTuning(page,'Equal','19 equal');const over=await panel.boundingBox(),canvas=await q('canvas').boundingBox();
 assert.ok(over.x+over.width<820&&over.x+over.width>canvas.x);await page.mouse.click(780,canvas.y+canvas.height/2);assert.equal(await panel.count(),0);assert.equal(await page.locator('.event').count(),0);
 // All four kinds of file are real downloads, also on a phone, and a scale can be mapped.
 await page.setViewportSize({width:390,height:800});await openTuningMore(page);await page.locator('#math-tools summary').click();
 assert.match(await q('math-comparison').textContent(),/81\/80/);await q('math-map').click();
 assert.match(await q('math-analysis').textContent(),/MOS 5L 2s/);assert.equal(await q('math-reference').inputValue(),'mapped-1');
 for(const ext of ['scl','kbm','tun','syx']){
  await q('math-format').selectOption(ext);d=page.waitForEvent('download');await q('math-export').click();const file=await d;
  assert.equal(file.suggestedFilename(),'mapped-1.'+ext);const bytes=await readFile(await file.path());
  if(ext==='syx')assert.equal(bytes.length,408);else assert.ok(bytes.length>30);
 }
 await q('math-diamond').click();assert.equal(await page.locator('#rail-degrees button').count(),49);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);await page.close();
 console.log('Tuning panel passed: beside the notes, T, root, equal/just, exact values, scales and modes, carry on retune, gutter labels, undo, remove, save/load, over the notes, files');
}
