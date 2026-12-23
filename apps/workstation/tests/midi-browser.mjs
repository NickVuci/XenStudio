import {openCommands} from './reveal-helper.mjs';
// B.08.1 MIDI menu in the running workstation: availability, the three modes, the file XenCore's exporter
// makes for the same choices, and the document left unchanged. The files themselves are tested in XenCore.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as m from 'xencore';
import * as music from 'xencore/music';
import {createPitchDocument,decodePitchDocument,encodePitchDocument,exportMidi,planRail} from 'xencore/project';

const cents=hz=>1200*Math.log2(hz);
function fixtures(){
 const free=encodePitchDocument(createPitchDocument({project:music.createPitchContourProject({events:[
  music.createSecondsEvent({id:'a',start:0,duration:1,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:cents(220)}]}),
  music.createSecondsEvent({id:'b',start:0,duration:1,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:cents(220*2**(7/22))},{offsetSeconds:1,pitch:cents(330)}]})]})}));
 const context=planRail(null,{rootHz:220,period:'2/1',tuning:{family:'equal',divisions:'19'},scale:null}).context;
 const deg=k=>m.degreePitchIdentity({referenceId:'tuning',memberId:'step-'+k,periodIndex:0n});
 const tuned=encodePitchDocument(createPitchDocument({project:music.createPitchContourProject({context,events:[0,6,11].map((k,i)=>
  music.reconstructPitchContour({anchor:'seconds',id:'n'+i,start:i*.5,duration:.5,amplitude:.1,pitchAnchor:deg(k),knotIndex:0,displacementCents:0,offsets:[{offsetSeconds:0,cents:0}]},context))})}));
 return {free,tuned};
}
/** The file XenCore writes for a project and these choices. */
const expected=(text,options)=>new Uint8Array(exportMidi(decodePitchDocument(text),options).download.bytes);

export async function verifyMidiExport(browser,url){
 const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id);
 const {free,tuned}=fixtures();
 async function load(text,name){await q('file').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(text)});await q('status').filter({hasText:'Project loaded.'}).waitFor();}
 // The menu refreshes on its (asynchronous) toggle event.
 async function openMenu(expectTuning){
  await page.locator('#midi-menu > summary').click();
  await page.waitForFunction(v=>document.querySelector('#midi-menu').open&&document.querySelector('input[name=midi-mode][value=tuning]').disabled===v,expectTuning);
 }
 async function exportAs(mode){
  await openCommands(page,'midi-options');
  await page.locator('input[name=midi-mode][value="'+mode+'"]').check();
  const d=page.waitForEvent('download');await q('midi-export').click();const dl=await d;
  return {name:dl.suggestedFilename(),bytes:new Uint8Array(await readFile(await dl.path()))};
 }
 try{
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
  // Empty project: menu opens, export is disabled with a reason.
  await openMenu(false);
  assert.equal(await q('midi-export').isDisabled(),true);
  assert.match(await q('midi-mode-help').textContent(),/no notes/);
  await page.locator('#midi-menu > summary').click();

  await load(free,'free.json');
  await openMenu(true);
  assert.equal(await page.locator('input[name=midi-mode][value=tuning]').isDisabled(),true,'tuning mode needs the tuning panel');
  assert.equal(await q('midi-bend').inputValue(),'48','MPE defaults to ±48');
  const revision=await q('document-state').textContent();
  const mpe=await exportAs('mpe');
  assert.equal(mpe.name,'xen-workstation-mpe.mid');
  assert.deepEqual(mpe.bytes,expected(free,{mode:'mpe',bendRange:48}));
  assert.match(await q('midi-result').textContent(),/2 notes, 1 track · pitch bend ±48 semitones\. Set the synth's pitch-bend range to ±48\./);
  assert.equal(await q('document-state').textContent(),revision,'export does not change the document state');

  await page.locator('input[name=midi-mode][value=split]').check();
  assert.equal(await q('midi-bend').inputValue(),'2','split defaults to ±2');
  await q('midi-bend').selectOption('12');
  const split=await exportAs('split');
  assert.equal(split.name,'xen-workstation-split.mid');
  assert.deepEqual(split.bytes,expected(free,{mode:'split',bendRange:12}),'chosen range is written');
  await page.locator('input[name=midi-mode][value=mpe]').check();
  assert.equal(await q('midi-bend').inputValue(),'12','a chosen range is kept across modes');

  await page.locator('#midi-menu > summary').click();
  await load(tuned,'tuned.json');
  await openMenu(false);
  assert.equal(await page.locator('input[name=midi-mode][value=tuning]').isDisabled(),false);
  const zip=await exportAs('tuning');
  assert.equal(zip.name,'xen-workstation-tuning.zip');
  assert.deepEqual(zip.bytes,expected(tuned,{mode:'tuning'}));
  assert.equal(await q('midi-bend-row').isHidden(),true,'no bend range for plain notes');
  assert.match(await q('status').textContent(),/MIDI export requested: xen-workstation-tuning\.zip/);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
}
