// Tuning rail beside the piano roll's note labels: collapsed by default,
// direct root / period / tuning / scale choices, undo and save/load.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
export async function verifyTuningRail(browser,url){
 const page=await browser.newPage({viewport:{width:1280,height:850},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id);
 await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
 // Collapsed by default, on the pitch axis beside its navigator.
 assert.equal(await q('tuning-rail').getAttribute('data-expanded'),'false');
 assert.equal(await q('tuning-rail-panel').isHidden(),true);
 const geometry=await page.evaluate(()=>{const r=id=>document.getElementById(id).getBoundingClientRect();return {rail:r('add-tuning'),nav:document.querySelector('.pitch-axis-controls').getBoundingClientRect(),canvas:r('canvas')};});
 assert.ok(geometry.rail.right<=geometry.nav.left+1&&geometry.rail.top<geometry.canvas.bottom&&geometry.rail.width>0&&geometry.canvas.left<=geometry.nav.right+1);
 assert.equal(await q('tuning-rail-summary').textContent(),'Free pitch');
 await q('canvas').focus();await page.keyboard.press('t');
 assert.equal(await q('tuning-rail').getAttribute('data-expanded'),'true');
 const open=await page.evaluate(()=>document.getElementById('tuning-rail').getBoundingClientRect().width);assert.ok(open>200);
 // Tuning: one click creates 12 equal divisions on the chosen root and turns snapping on.
 await q('rail-root-note').selectOption({label:'C'});await q('rail-root-octave').fill('4');await q('rail-root-octave').dispatchEvent('change');
 await page.locator('#rail-family [data-value=equal]').click();
 await page.locator('#rail-edo-chips [data-divisions="12"]').click();
 assert.match(await q('rail-headline').textContent(),/12-EDO/);
 assert.equal(await q('rail-snap').isChecked(),true);
 assert.ok(Math.abs(Number(await q('rail-root-hz').inputValue())-261.626)<.01);
 assert.ok(await page.locator('[data-axis-tick=degree]').count()>=6,'gutter shows degree labels');
 assert.equal(await page.locator('[data-axis-tick=pitch]').count(),0,'Hz labels give way to degree labels');
 assert.ok((await page.locator('[data-axis-tick=degree]').allTextContents()).some(t=>/^\d+\\12$/.test(t)),'equal steps read as i\\N');
 // More tunings: add 22-EDO beside 12-EDO; it is drawn, snapped to and labelled, and Snap can be turned off.
 await q('rail-extra-value').fill('22');await page.locator('#rail-extra-add button[type=submit]').click();
 const extra=page.locator('#tuning-rail-panel .guide-row[data-guide-id=edo22]');
 assert.equal(await extra.getByLabel('Snap to tuning edo22').isChecked(),true);assert.equal(await extra.getByLabel('Show tuning edo22').isChecked(),true);
 assert.equal(await extra.getByLabel('Colour of tuning edo22').count(),1,'colours sit with the tuning in the rail');
 assert.ok(await page.locator('.tonal-guide').count()>12);
 assert.ok((await page.locator('[data-axis-tick=degree]').allTextContents()).some(t=>/\\22/.test(t)),'22-EDO steps are labelled');
 await extra.getByLabel('Snap to tuning edo22').uncheck();assert.equal(await extra.getByLabel('Snap to tuning edo22').isChecked(),false);
 await extra.getByRole('button',{name:'Remove tuning edo22'}).click();assert.equal(await extra.count(),0);
 // Scale: a named scale, then a mode change, then a degree toggle.
 await q('rail-scale').selectOption({label:'Major'});
 assert.equal(await page.locator('#rail-degrees [aria-pressed=true]').count(),7);
 await q('rail-mode').selectOption({label:'Aeolian · LsLLsLL'});
 assert.deepEqual(await page.locator('#rail-degrees [aria-pressed=true]').evaluateAll(b=>b.map(x=>Number(x.dataset.degree))),[0,2,3,5,7,8,10]);
 await page.locator('#rail-degrees [data-degree="11"]').click();
 assert.equal(await page.locator('#rail-degrees [aria-pressed=true]').count(),8);
 assert.equal(await q('rail-scale').inputValue(),'custom');
 // Changing the tuning carries the scale; the period choice is one click.
 await page.locator('#rail-edo-chips [data-divisions="19"]').click();
 assert.equal(await page.locator('#rail-degrees button').count(),19);
 assert.equal(await page.locator('#rail-degrees [aria-pressed=true]').count(),8);
 await page.locator('#rail-period-choices [data-value="3/1"]').click();
 assert.match(await q('rail-headline').textContent(),/19-EDT/);
 await page.locator('#rail-period-choices [data-value="2/1"]').click();
 // Just intonation and temperament presets, then undo back to equal.
 await page.locator('#rail-family [data-value=just]').click();
 assert.match(await q('rail-headline').textContent(),/5-limit/);
 assert.equal(await page.locator('[data-axis-title=pitch]').textContent(),'Ratio');
 await page.locator('#rail-family [data-value=temperament]').click();
 await q('rail-temp-preset').selectOption('meantone-quarter');
 assert.equal(await q('rail-generator').inputValue(),'5^(1/4)');
 assert.match(await q('rail-generator-cents').textContent(),/696\.58/);
 await q('undo').click();await q('undo').click();
 assert.match(await q('rail-headline').textContent(),/19-EDO/);
 assert.ok(await page.locator('.tonal-guide').count()>0,'guides return after undo');
 // Invalid input is refused without changing the project.
 const before=await q('edit-action').textContent();
 await q('rail-divisions').fill('0');await q('rail-divisions').dispatchEvent('change');
 assert.match(await q('rail-message').textContent(),/Divisions/);assert.equal(await q('edit-action').textContent(),before);
 // Save, collapse and reload: the rail reads its state from the document.
 const d=page.waitForEvent('download');await q('save').press('Space');const saved=await readFile(await (await d).path(),'utf8');
 await q('tuning-rail-close').click();
 assert.equal(await q('tuning-rail').getAttribute('data-expanded'),'false');
 assert.match(await q('tuning-rail-summary').textContent(),/19-EDO/);
 await page.locator('#rail-family [data-value=off]').evaluate(b=>b.click());
 assert.equal(await q('tuning-rail-summary').textContent(),'Free pitch');
 assert.equal(await q('rail-snap').isChecked(),false,'CR-006: removing the last tuning restores free pitch');
 await q('file').setInputFiles({name:'rail.json',mimeType:'application/json',buffer:Buffer.from(saved)});
 await q('status').filter({hasText:'Project loaded.'}).waitFor();
 assert.match(await q('tuning-rail-summary').textContent(),/19-EDO · 8-note scale · C4/);
 assert.ok(await page.locator('.tonal-guide').count()>0,'loaded rail tuning is shown');
 // Narrow screens: the expanded panel floats over the plot without overflow.
 await page.setViewportSize({width:390,height:800});await q('add-tuning').click();await q('pitch-settings').click();
 const narrow=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,panel:document.getElementById('tuning-rail-panel').getBoundingClientRect().width}));
 assert.ok(!narrow.overflow&&narrow.panel>200);
 // Exercise all four file paths with real downloads and a mapped scale.
 await page.locator('#math-tools summary').click();
 assert.match(await q('math-comparison').textContent(),/81\/80/);
 await q('math-map').click();
 assert.match(await q('math-analysis').textContent(),/MOS 5L 2s/);
 assert.equal(await q('math-reference').inputValue(),'mapped-1');
 for(const ext of ['scl','kbm','tun','syx']){
  await q('math-format').selectOption(ext);
  const download=page.waitForEvent('download');
  await q('math-export').click();
  const file=await download;
  assert.equal(file.suggestedFilename(),'mapped-1.'+ext);
  const bytes=await readFile(await file.path());
  if(ext==='syx')assert.equal(bytes.length,408);
  else assert.ok(bytes.length>30);
 }
 await q('math-diamond').click();
 assert.equal(await page.locator('#rail-degrees button').count(),49);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);await page.close();
 console.log('Tuning rail passed: collapsed default, T toggle, root note, period, equal/just/temperament, named/MOS/custom scales, carry on retune, gutter labels, undo, invalid input, save/load, narrow layout');
}
