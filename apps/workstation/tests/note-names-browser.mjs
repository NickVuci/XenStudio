// Named pitch targets: a version 3 link shows its names in the gutter, on the
// degree buttons and beside each note, and a new or moved note takes the name
// of the target it lands on.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
export async function verifyNoteNames(browser,url){
 const page=await browser.newPage({viewport:{width:1280,height:850},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id),names=()=>page.locator('.note-name').allTextContents();
 const targets=[[0,'C'],[7,'D\uE315'],[30,'F'],[42,'G'],[65,'vB']];
 const link='#tonnetz='+encodeURIComponent(JSON.stringify([3,72,'2/1',261.6255653,60,targets,
  [['Lower',[[0,2,0],[2,2,-30]]],['Upper',[[0,2,42],[2,2,65]]]]]));
 try{
  await page.goto(url+link);await q('status').filter({hasText:'Lower and Upper are ready.'}).waitFor();
  assert.deepEqual((await names()).sort(),['C','G','G','vB']);
  assert.equal(await page.locator('.binding-link').count(),4,'a bound note keeps its link mark');
  assert.equal(await page.locator('[data-axis-title=pitch]').textContent(),'Note');
  const gutter=await page.locator('[data-axis-tick=degree]').allTextContents();
  assert.ok(gutter.includes('C')&&gutter.includes('D\uE315')&&gutter.every(t=>targets.some(x=>x[1]===t)),gutter.join(' '));
  assert.ok(await page.evaluate(()=>document.fonts.check('12px "Secor Signs"','\uE315')),'the signs font is loaded');
  // Drawing on the active track snaps to a named target.
  const box=await q('canvas').boundingBox(),f=await page.locator('.note-name',{hasText:/^vB$/}).boundingBox();
  await page.mouse.move(box.x+box.width*.7,f.y+f.height+7);await page.mouse.down();await page.mouse.move(box.x+box.width*.8,f.y+f.height+7,{steps:3});await page.mouse.up();
  assert.deepEqual((await names()).sort(),['C','G','G','vB','vB']);
  // Undo and redo take the name with the note.
  await q('undo').click();assert.deepEqual((await names()).sort(),['C','G','G','vB']);await q('redo').click();
  // Degree buttons carry the names, and the file keeps them.
  await q('canvas').focus();await page.keyboard.press('t');
  const chip=await page.locator('#rail-degrees [data-degree="65"]').textContent();assert.equal(chip,'vB');
  const download=page.waitForEvent('download');await q('save').click();const saved=await readFile(await (await download).path(),'utf8');
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
  await q('file').setInputFiles({name:'names.json',mimeType:'application/json',buffer:Buffer.from(saved)});await q('status').filter({hasText:'Project loaded.'}).waitFor();
  assert.deepEqual((await names()).sort(),['C','G','G','vB','vB']);
  assert.deepEqual(errors,[]);
  console.log('Note names passed: version 3 link, gutter, notes, degree buttons, drawing, signs font, save/load');
 }finally{await page.close();}
}
