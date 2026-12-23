// A project too heavy for the audio budget, in the app. XenSound predicts and limits the cost, and tests that;
// here the app has to say so before Play, stop where it said, and with the Mobile profile keep playing and
// list what it skipped.
import assert from 'node:assert/strict';
import {createPitchContourProject,createSecondsEvent} from 'xencore/music';
import {addInstrument,createPitchDocument,emptySound,encodePitchDocument,setDefaultInstrument} from 'xencore/project';
import {instantiate} from '@nickvuci/xensound/instruments';
import {HYBRID_PRESETS,hybridCost} from '@nickvuci/xensound/synthesis';

const BUDGET=512;
/** One light note, then a chord that needs about one and a half times the budget from 1.5 s on. */
function heavyProject(){
 const costly=HYBRID_PRESETS.map(p=>instantiate(p,{instanceId:'heavy'})).sort((a,b)=>hybridCost(b.values)-hybridCost(a.values))[0];
 const voices=Math.ceil(1.5*BUDGET/hybridCost(costly.values));
 const note=(id,start,duration,pitch)=>createSecondsEvent({id,start,duration,amplitude:.02,pitchCurve:[{offsetSeconds:0,pitch}]});
 const events=[note('first',0,1,9400),...Array.from({length:voices},(_,i)=>note('chord'+i,1.5,1,8400+i*31))];
 const sound=setDefaultInstrument(addInstrument(emptySound(),costly),'heavy');
 return encodePitchDocument(createPitchDocument({project:createPitchContourProject({events}),sound}));
}

async function open(browser,url,{profile}={}){
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(url);
 await page.locator('#status').filter({hasText:'Ready.'}).waitFor();
 if(profile)await page.evaluate(id=>{const s=document.getElementById('profile-choice');s.value=id;s.dispatchEvent(new Event('change'));},profile);
 await page.locator('#file').setInputFiles({name:'heavy.json',mimeType:'application/json',buffer:Buffer.from(heavyProject())});
 await page.locator('#status').filter({hasText:'Project loaded.'}).waitFor();
 return {page,errors};
}

export async function verifyOverload(browser,url){
 {
  const {page,errors}=await open(browser,url);
  try{
   // Every playback status in order.
   await page.evaluate(()=>{
    window.__statuses=[];const node=document.getElementById('playback-status');
    new MutationObserver(()=>window.__statuses.push(node.textContent)).observe(node,{childList:true,characterData:true,subtree:true});
   });
   await page.locator('#play').click();
   await page.locator('#status').filter({hasText:'Audio budget'}).waitFor();
   const shown=await page.locator('#status').textContent();
   await page.waitForFunction(()=>window.__statuses.some(s=>s.startsWith('Playback: ')));
   const statuses=await page.evaluate(()=>window.__statuses);
   const warned=statuses.findIndex(s=>s.startsWith('Audio budget')),playing=statuses.indexOf('Playing.'),stopped=statuses.find(s=>s.startsWith('Playback: '));
   assert.ok(warned>=0&&playing>warned,'the warning comes before playback starts: '+JSON.stringify(statuses));
   // The warning's figure is the engine's own refusal, rounded.
   const predicted=Number(/needing (\d+) of 512 OVE \(effects racks \d+%, \d+ voices\)/.exec(shown)?.[1]),needs=Number(/needs ([\d.]+) OVE/.exec(stopped)?.[1]);
   assert.ok(Math.abs(predicted-needs)<=.05*needs,'warning '+shown+' and refusal '+stopped);
   assert.deepEqual(errors,[]);
  }finally{await page.close();}
 }
 const {page,errors}=await open(browser,url,{profile:'mobile'});
 try{
  await page.locator('#play').click();
  await page.locator('#status').filter({hasText:'Audio overload:'}).waitFor();
  const shown=await page.evaluate(()=>({status:document.getElementById('status').textContent,hidden:document.getElementById('overload-report').hidden,
   lines:[...document.querySelectorAll('#overload-list li')].map(li=>li.textContent),state:document.getElementById('playback-status').textContent}));
  await page.locator('#pause').click();
  assert.match(shown.status,/^Audio overload: \d+ (note|notes|releasing note|releasing notes)/);
  assert.equal(shown.hidden,false,'the report is shown in More > Playback profile');
  assert.ok(shown.lines.length>0&&shown.lines.every(l=>/^Note at [\d.]+ s: (skipped \((audio budget|voice limit) |release ended early)/.test(l)),JSON.stringify(shown.lines.slice(0,3)));
  assert.ok(!/^Playback: /.test(shown.state),'playback was not stopped by the budget: '+shown.state);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
}
