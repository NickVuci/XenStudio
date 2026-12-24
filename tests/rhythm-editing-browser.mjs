import {editCommand,openMenu} from './reveal-helper.mjs';
// B.07.5 Editing section and inspector: explicit seconds/beats/mixed state,
// stored beats (read-only), a reason for every disabled action and the
// consequence of every enabled one, the New-notes chip, and unchanged
// conversion and quantize semantics.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {openRhythmRail,openLaneLevels} from './rhythm-rail-helpers.mjs';
const fixture={format:'xen-workstation-project-v1',pitchContext:null,rhythm:null,music:{format:'xen-music-contour-v1',
 tempoMap:{format:'xen-tempo-map-v1',startSeconds:'0/1',points:[{beat:'0/1',bpm:'60/1',interpolation:'step'}]},events:[
 {id:'secs',time:{kind:'seconds',start:.5,duration:1},amplitude:.1,pitch:{kind:'absolute',knots:[{offsetSeconds:0,pitch:6000}]}},
 {id:'beat',time:{kind:'beats',startBeat:'7/2',durationBeats:'1/1'},amplitude:.1,pitch:{kind:'absolute',knots:[{offsetBeats:'0/1',pitch:6400}]}}]}};
export async function verifyRhythmEditing(browser,url){
 const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id),text=id=>q(id).textContent();
 async function save(){const d=page.waitForEvent('download');await openMenu(page);await q('save').click();return JSON.parse(await readFile(await (await d).path(),'utf8'));}
 async function pick(id){const b=await page.locator('[data-hit-id="'+id+'"]').boundingBox();await page.mouse.click(b.x+b.width/2,b.y+b.height/2);}
 try{
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
  await q('file').setInputFiles({name:'editing.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await q('status').filter({hasText:'Project loaded.'}).waitFor();
  await openRhythmRail(page);await q('rhythm-metre').selectOption('4/4');
  await page.locator('[data-rhythm-section="editing"]').click();
  // No selection: one general reason, every action disabled, no per-action noise.
  assert.equal(await text('rhythm-anchor-state'),'No selection');assert.equal(await text('rhythm-editing-reason'),'Select notes to anchor or quantize them.');
  for(const id of ['rhythm-beats','rhythm-seconds','rhythm-quantize']){assert.equal(await q(id).isDisabled(),true);assert.equal(await text(id+'-note'),'');}
  // New events: help text and the quick-strip chip (CA-01).
  assert.match(await text('rhythm-new-anchor-help'),/anchored to seconds: they stay put/);assert.equal(await q('rhythm-anchor-chip').isHidden(),true);
  await q('rhythm-new-anchor').selectOption('beats');
  assert.match(await text('rhythm-new-anchor-help'),/anchored to beats: they follow tempo changes/);assert.equal(await q('rhythm-anchor-chip').isVisible(),true);
  await q('rhythm-new-anchor').selectOption('seconds');assert.equal(await q('rhythm-anchor-chip').isHidden(),true);
  await q('rhythm-new-anchor').selectOption('beats');await q('rhythm-anchor-chip').click();
  assert.equal(await page.evaluate(()=>document.activeElement.id),'rhythm-new-anchor');
  await q('rhythm-new-anchor').selectOption('seconds');
  const base=await save();
  // R-030: one beat note shows its stored beats exactly; the seconds field stays the edit path.
  await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();await pick('beat');
  assert.equal(await text('event-stored'),'Stored: beat 3 + 1/2, length 1 beat. Follows the tempo; the seconds above are evaluated from the tempo map.');
  assert.equal(Number(await q('event-start').inputValue()),3.5);
  assert.equal(await text('rhythm-anchor-state'),'1 note · beats: follows the tempo. Stored: beat 3 + 1/2, length 1 beat');
  assert.equal(await q('rhythm-beats').isDisabled(),true);assert.equal(await text('rhythm-beats-note'),'Already anchored to beats.');
  assert.equal(await q('rhythm-seconds').isDisabled(),false);assert.match(await text('rhythm-seconds-note'),/will stay put when the tempo changes/);
  assert.equal(await q('rhythm-quantize').isDisabled(),false);assert.match(await text('rhythm-quantize-note'),/earliest onset lands on the nearest snap guide/);
  await pick('secs');assert.equal(await text('event-stored'),'Stored: seconds. Stays in place when the tempo changes.');
  // R-029 mixed selection: quantize disabled with the reason; conversions explain their effect.
  await editCommand(page,'select-all');
  assert.equal(await text('rhythm-anchor-state'),'2 notes · mixed anchors (1 seconds, 1 beats)');
  assert.match(await text('selection-summary'),/2 events .* · 1 seconds, 1 beats$/);
  assert.equal(await q('rhythm-quantize').isDisabled(),true);assert.equal(await text('rhythm-quantize-note'),'Mixed anchors: anchor the selection to one type before quantizing.');
  assert.equal(await text('rhythm-beats-note'),'1 note will follow tempo changes. Their current timing is kept (numerical conversion).');
  assert.deepEqual(await save(),base,'reading the selection changes nothing');
  // Conversion keeps timing; then the group can be quantized.
  await q('rhythm-beats').click();assert.equal(await q('undo').getAttribute('aria-label'),'Undo: Anchor to beats');
  const converted=await save();assert.deepEqual(converted.music.events.map(e=>e.time.kind),['beats','beats']);
  assert.equal(converted.music.events[1].time.startBeat,'7/2','an already beat-anchored note is untouched');
  assert.equal(await text('rhythm-anchor-state'),'2 notes · beats: follow the tempo');
  assert.equal(await q('rhythm-quantize').isDisabled(),false);
  await pick('secs');assert.ok(Math.abs(Number(await q('event-start').inputValue())-.5)<1e-9,'timing kept');
  // Without a snap level quantize says what is missing.
  // Quantize follows the Snap time switch (owner decision, B.07.6 follow-up).
  await q('rhythm-snap').uncheck();
  assert.equal(await q('rhythm-quantize').isDisabled(),true);assert.equal(await text('rhythm-quantize-note'),'Quantize follows Snap time: turn on Snap time in the Rhythm bar.');
  await q('rhythm-snap').check();assert.equal(await q('rhythm-quantize').isDisabled(),false);
  await page.locator('[data-rhythm-section="references"]').click();
  await openLaneLevels(page,'main');for(const level of ['cycle','pulse'])await page.locator('[data-grid-id="main"][data-level-id="'+level+'"][data-rhythm-target="snap"]').uncheck();
  assert.equal(await q('rhythm-quantize').isDisabled(),true);assert.equal(await text('rhythm-quantize-note'),'Quantize needs a Snap level: turn on Snap for a lane under Lanes.');
  await page.locator('[data-grid-id="main"][data-level-id="pulse"][data-rhythm-target="snap"]').check();
  await page.locator('[data-rhythm-section=editing]').click();
  await q('rhythm-quantize').click();assert.equal(await q('undo').getAttribute('aria-label'),'Undo: Quantize group onset');
  const quantized=await save();// Oracle: only the picked note is selected; its onset beat 1/2 ties between pulses 0 and 1, and ties go earlier.
  assert.deepEqual(quantized.music.events.map(e=>e.time.startBeat),['0/1','7/2']);
  await q('undo').click();const unquantized=await save();assert.deepEqual(unquantized.music,converted.music);
  // B.07.7d: lane Snap choices are saved edits too; undo walks back through them.
  assert.deepEqual(unquantized.guides,{rhythm:{main:{levels:{cycle:{snap:false}}}}});
  for(let i=0;i<3;i++)await q('undo').click();assert.deepEqual(await save(),converted);
  await q('undo').click();assert.deepEqual(await save(),{...base,rhythm:converted.rhythm});
  // Phone: the actions stack without page overflow.
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);
  console.log('Rhythm editing passed: explicit selection state, stored beats in the inspector, reasons and effects, New-notes chip, conversion, quantize, undo, phone');
 }finally{await page.close();}
}
