// The piano roll and the app around it in real browsers. Strict: a pull request that touches the
// piano roll or the musical model waits for it in Chromium, and it runs in all three browsers at night.
//   npm run test:roll       the piano roll and panels, a few minutes
//   XEN_BROWSERS=chromium,firefox,webkit    which browsers (default chromium, the only one that gets the
//                                           full scenario at the end)
import {editCommand,followMenus,muteDrawing,openCommands,seekTo,showBars} from './reveal-helper.mjs';
import {verifyTouchNavigation} from './touch-navigation-browser.mjs';
import {verifySystems} from './systems-browser.mjs';
import {verifyPhone} from './phone-browser.mjs';
import {verifyChordTool} from './chord-tool-browser.mjs';
import {verifyHexBoard} from './hex-board-browser.mjs';
import {verifyHexEditor} from './hex-editor-browser.mjs';
import {verifyChordBook,verifySplitChords} from './chord-book-browser.mjs';
import {verifyHexPractice} from './hex-practice-browser.mjs';
import {verifyPractice} from './practice-browser.mjs';
import assert from 'node:assert/strict';
import {engines,likeChromium} from './engines.mjs';
import {openRhythmRail,openLaneLevels,openLaneExact} from './rhythm-rail-helpers.mjs';
import {verifyEvaluation} from './evaluation-browser.mjs';
import {verifySoundUI} from './sound-browser.mjs';
import {verifyOverload} from './overload-browser.mjs';
import {verifyBackgroundPlayback} from './background-playback-browser.mjs';
import {verifyTouchAudioUnlock} from './touch-audio-browser.mjs';
import {verifyInstrumentPanel,verifyClassicInstrument,verifyStudioProjects} from './instrument-browser.mjs';
import {verifyIndexedRecovery} from './indexed-recovery-browser.mjs';
import {verifyNativeCanvas} from './native-canvas-browser.mjs';
import {verifyFileRecoveryHost} from './file-recovery-host-browser.mjs';
import {verifyTonalHost} from './tonal-host-browser.mjs';
import {verifyTuningPanel} from './tuning-panel-browser.mjs';
import {verifyTemperaments} from './temperament-browser.mjs';
import {verifyCommas} from './comma-browser.mjs';
import {verifyNoteNames} from './note-names-browser.mjs';
import {verifyRhythmRail} from './rhythm-rail-browser.mjs';
import {verifyRhythmReferences} from './rhythm-references-browser.mjs';
import {verifyRhythmTempo} from './rhythm-tempo-browser.mjs';
import {verifyRhythmEditing} from './rhythm-editing-browser.mjs';
import {verifyRhythmSnap} from './rhythm-snap-browser.mjs';
import {verifyGuides} from './guides-browser.mjs';
import {verifyTracks} from './tracks-browser.mjs';
import {verifyMidiExport} from './midi-browser.mjs';
import {verifyIdentityHost} from './identity-host-browser.mjs';
import {verifyTransformHost} from './transform-host-browser.mjs';
import {measureInteractionLatency} from './interaction-latency-browser.mjs';
import {verifyIntegratedWorkflows} from './integrated-workflows-browser.mjs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const playwright=process.env.PLAYWRIGHT_MODULE?await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href):await import('playwright');
// Exercise the same launcher users run, from a non-root working directory.
const server=spawn(process.env.PYTHON??'python3',[resolve(root,'scripts/serve.py'),'--port','0'],{
  cwd:resolve(root,'tests'),stdio:['ignore','pipe','inherit']
});
let url;
try {
  url=await new Promise((resolveUrl,reject)=>{
    let data='';
    const timeout=setTimeout(()=>reject(Error('Local server did not start')),10000);
    const finish=(fn,value)=>{clearTimeout(timeout);fn(value);};
    server.stdout.on('data',chunk=>{
      data+=chunk.toString();
      if(data.includes('\n'))finish(resolveUrl,data.trim());
    });
    server.once('error',e=>finish(reject,e));
    server.once('exit',code=>finish(reject,Error('Local server exited: '+code)));
  });
}catch(e){server.kill();throw e;}
// Test-only views of the project file. Fixtures are written as plain seconds
// events ({events:[{id,start,duration,amplitude,pitchCurve}]}) or as an anchored
// view ({anchor:'seconds',event} / {anchor:'beats',id,startBeat,...}); every load
// and save goes through the one project file format.
const PROJECT='xen-workstation-project-v1',MUSIC='xen-music-contour-v1';
function wireEvent(e){
 if(e.time)return e;
 if(e.anchor==='beats')return {id:e.id,time:{kind:'beats',startBeat:e.startBeat,durationBeats:e.durationBeats},amplitude:e.amplitude,pitch:{kind:'absolute',knots:e.pitchCurve.map(k=>({offsetBeats:k.offsetBeats,pitch:k.pitch}))}};
 const n=e.anchor==='seconds'?e.event:e;
 return {id:n.id,time:{kind:'seconds',start:n.start,duration:n.duration},amplitude:n.amplitude,pitch:{kind:'absolute',knots:n.pitchCurve.map(k=>({offsetSeconds:k.offsetSeconds,pitch:k.pitch}))}};
}
function viewEvent(w){
 assert.equal(w.pitch.kind,'absolute','browser.mjs fixtures use absolute pitch only');
 const pitchCurve=w.pitch.knots.map(k=>({...k}));
 if(w.time.kind==='beats')return {anchor:'beats',id:w.id,startBeat:w.time.startBeat,durationBeats:w.time.durationBeats,amplitude:w.amplitude,pitchCurve};
 return {anchor:'seconds',event:{id:w.id,start:w.time.start,duration:w.time.duration,amplitude:w.amplitude,pitchCurve}};
}
function wire(doc){
 if(!doc.format)return {format:PROJECT,pitchContext:null,music:{format:MUSIC,tempoMap:null,events:doc.events.map(wireEvent)},rhythm:null};
 return {...doc,music:{...doc.music,events:doc.music.events.map(wireEvent)}};
}
function view(doc){assert.equal(doc.format,PROJECT);return {...doc,music:{...doc.music,events:doc.music.events.map(viewEvent)}};}
const plain=doc=>({events:doc.music.events.map(e=>{assert.equal(e.anchor,'seconds');return e.event;})});
async function loadEmpty(p){
 await p.locator('#file').setInputFiles({name:'empty.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(wire({events:[]})))});
 await p.locator('#status').filter({hasText:'Project loaded.'}).waitFor();
}
const selected=engines(),failed=[];
// Every suite runs, whatever happened to the one before it, so one run shows everything that is wrong.
async function each(name,browser,suites){
  for(const suite of suites){
    try{await suite(browser,url);console.log('OK '+name+' '+suite.name);}
    catch(error){failed.push(name+' '+suite.name);console.error('FAILED '+name+' '+suite.name,error);}
  }
}
let browser;
const close=(actual,expected,tol)=>assert.ok(Math.abs(actual-expected)<tol,actual+' != '+expected);
try{
  for(const name of selected.filter(name=>name!=='chromium')){
    const other=likeChromium(await playwright[name].launch({headless:true}));await followMenus(other);
    try{await each(name,other,[
      verifyBackgroundPlayback,verifySoundUI,verifyInstrumentPanel,verifyIndexedRecovery,verifyNativeCanvas,verifyFileRecoveryHost,verifyTonalHost,verifyTuningPanel,verifyTemperaments,verifyCommas,verifySplitChords,
      verifyRhythmRail,verifyRhythmReferences,verifyRhythmTempo,verifyRhythmEditing,verifyRhythmSnap,verifySystems,verifyGuides,
      verifyMidiExport,verifyIdentityHost,verifyTransformHost,verifyIntegratedWorkflows,
      function interactionLatency(b,url){return measureInteractionLatency(b,url,name);},verifyEvaluation]);
    }finally{await other.close();}
  }
  if(selected.includes('chromium'))browser=await playwright.chromium.launch({headless:true,args:['--autoplay-policy=no-user-gesture-required']});
  if(browser){
  await followMenus(browser);
  await each('chromium',browser,[verifyBackgroundPlayback,verifySoundUI,verifyInstrumentPanel,verifyClassicInstrument,verifyStudioProjects,verifyOverload,
    function touchAudioUnlock(b,url){return verifyTouchAudioUnlock(playwright,url);},
    verifyIndexedRecovery,verifyNativeCanvas,verifyFileRecoveryHost,verifyTonalHost,verifyTuningPanel,verifyTemperaments,verifyCommas,verifySplitChords,verifyNoteNames,
    verifyRhythmRail,verifyRhythmReferences,verifyRhythmTempo,verifyRhythmEditing,verifyRhythmSnap,verifyTouchNavigation,verifyPhone,verifyChordTool,verifyHexBoard,verifyHexEditor,verifyChordBook,verifyHexPractice,verifyPractice,verifySystems,
    verifyGuides,verifyTracks,verifyMidiExport,verifyIdentityHost,verifyTransformHost,verifyIntegratedWorkflows,
    function interactionLatency(b,url){return measureInteractionLatency(b,url,'chromium');},
    function evaluation(b,url){return verifyEvaluation(b,url,{listening:true});}]);
  // The actual launcher finds both libraries and provides MIME types.
  const libraries=await (await fetch(url)).text().then(page=>JSON.parse(/<script type="importmap">(.*?)<\/script>/.exec(page)[1]).imports);
  for(const path of ['/src/app.mjs',libraries['xencore'],libraries['xencore/project'],libraries['@nickvuci/xensound/engine']]){
    const response=await fetch(new URL(path,url));
    assert.equal(response.status,200,path);
    assert.match(response.headers.get('content-type'),/javascript/i,path);
    assert.equal(response.headers.get('cache-control'),'no-store');
    await response.arrayBuffer();
  }
  const failure=await browser.newPage();
  // Model a misconfigured host (dependency missing or blocked by browser).
  await failure.route('**/xencore/packages/xen-music/index.mjs',route=>route.fulfill({
    status:404,contentType:'text/plain',body:'Missing dependency'
  }));
  await failure.goto(url);
  await failure.locator('#status[data-error=true]').waitFor();
  assert.match(await failure.locator('#status').textContent(),/Startup failed:.*npm start/i);
  await failure.close();
  const filePage=await browser.newPage();
  await filePage.goto(pathToFileURL(resolve(root,'index.html')).href);
  await filePage.locator('#status[data-error=true]').waitFor();
  assert.match(await filePage.locator('#status').textContent(),/local file rather than through HTTP/);
  await filePage.close();
  const page=await browser.newPage({viewport:{width:1100,height:850},acceptDownloads:true});
  let rejectNextConfirm=false;
  page.on('dialog',async d=>{if(d.type()==='confirm'&&rejectNextConfirm){rejectNextConfirm=false;await d.dismiss();}else await d.accept();});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    const Native=window.AudioContext,trace=[];
    window.__trace=trace;
    let counter=0;
    class TracedContext extends Native{
      constructor(...args){super(...args);window.__testAudio=this;}
      get baseLatency(){return window.__testReportedDelay!==undefined?0:super.baseLatency;}
      get outputLatency(){return window.__testReportedDelay??super.outputLatency;}
      getOutputTimestamp(){
        if(window.__testReportedDelay!==undefined){
          // Reproduce native Firefox: extrapolation cancels reported delay.
          const delay=window.__testReportedDelay;
          return {contextTime:Math.max(0,this.currentTime-delay),performanceTime:performance.now()-delay*1000};
        }
        if(window.__testOutputDelay!==undefined){
          return {contextTime:Math.max(0,this.currentTime-window.__testOutputDelay),performanceTime:performance.now()};
        }
        return super.getOutputTimestamp();
      }
      createOscillator(){
        const o=super.createOscillator(),id=++counter;
        for(const method of ['start','stop']){
          const original=o[method].bind(o);
          o[method]=(...args)=>{trace.push({id,method,args,hz:o.frequency.value,now:this.currentTime});return original(...args);};
        }
        for(const method of ['setValueAtTime','exponentialRampToValueAtTime','setTargetAtTime']){
          const original=o.frequency[method].bind(o.frequency);
          o.frequency[method]=(...args)=>{trace.push({id,method,args,now:this.currentTime});return original(...args);};
        }
        return o;
      }
    }
    window.AudioContext=TracedContext;
  });
  await page.goto(url);
  await page.locator('#status').filter({hasText:'Ready.'}).waitFor();
  await loadEmpty(page);
  const paths=page.locator('.xenroll-notes .event:not(.draft)');
  const box=async()=>{const b=await page.locator('#canvas').boundingBox(),p=await page.locator('.xenroll-plot').evaluate(el=>({left:Number(el.getAttribute('x')),width:Number(el.getAttribute('width'))}));return {...b,plotLeft:p.left,plotWidth:p.width};};
  async function pt(t,p){
    const b=await box();return {x:b.x+(b.plotLeft+t*b.plotWidth)*b.width/1000,y:b.y+(28+p*390)*b.height/440};
  }
  async function drag(a,b,steps=8){
    await page.mouse.move(a.x,a.y);await page.mouse.down();
    await page.mouse.move(b.x,b.y,{steps});await page.mouse.up();
  }
  async function saveDocument(){
    const p=page.waitForEvent('download');await page.locator('#save').click();
    const d=await p;return view(JSON.parse(await readFile(await d.path(),'utf8')));
  }
  async function save(){return plain(await saveDocument());}
  async function load(project){
    await page.locator('#file').setInputFiles({name:'project.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(wire(project)))});
    await page.locator('#status').filter({hasText:'Project loaded.'}).waitFor({timeout:30000});
  }
  // Two overlapping continuous-pitch events; notes need one point only.
  await drag(await pt(.12,.48),await pt(.4,.48));
  await drag(await pt(.22,.68),await pt(.48,.68));
  assert.equal(await paths.count(),2);
  assert.equal((await saveDocument()).format,PROJECT);let p=await save();
  close(p.events[0].start,.96,.03);close(p.events[0].duration,2.24,.03);
  assert.equal(p.events[0].pitchCurve.length,1);
  assert.ok(p.events[0].start+p.events[0].duration>p.events[1].start);
  assert.ok(await page.evaluate(()=>__trace.some(x=>x.method==='start')));
  // Freeform curve is one event, with multiple pitch points, not retriggered notes.
  await page.locator('#draw-tool').click();await page.locator('[data-tool=curve]').click();
  const before=await page.evaluate(()=>__trace.length);
  const a=await pt(.18,.35),b=await pt(.32,.18),c=await pt(.54,.45);
  await page.mouse.move(a.x,a.y);await page.mouse.down();
  await page.mouse.move(b.x,b.y,{steps:8});await page.waitForTimeout(70);
  await page.mouse.move(c.x,c.y,{steps:8});await page.mouse.up();
  p=await save();assert.equal(p.events.length,3);
  const glide=p.events[2];assert.ok(glide.pitchCurve.length>3);
  assert.ok(glide.pitchCurve.some((x,i)=>i&&x.pitch!==glide.pitchCurve[i-1].pitch));
  const trace=await page.evaluate(n=>__trace.slice(n),before);
  assert.ok(trace.some(x=>x.method==='setTargetAtTime'),'live pitch audition');
  assert.equal(trace.filter(x=>x.method==='start').length,1,'one oscillator for curve audition');
  // Select and move a note. Resize by dragging selected end grip.
  await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();
  await drag(await pt(.15,.48),await pt(.20,.42));
  let q=await save();const moved=q.events[0];close(moved.start-p.events[0].start,.4,.04);
  close(moved.duration,p.events[0].duration,.0001);
  close(moved.pitchCurve[0].pitch-p.events[0].pitchCurve[0].pitch,216,12);
  const handle=page.locator('[data-resize-id]');
  const h=await handle.boundingBox(),delta=(await box()).width*(await box()).plotWidth/1000*.10;
  await drag({x:h.x+h.width/2,y:h.y+h.height/2},{x:h.x+h.width/2+delta,y:h.y+h.height/2});
  const resized=(await save()).events[0];close(resized.duration-moved.duration,.8,.04);
  assert.equal(resized.pitchCurve[0].pitch,moved.pitchCurve[0].pitch);
  await editCommand(page,'delete');assert.equal(await paths.count(),2);
  // Navigation and file save/load: viewport changes don't retune or mutate events.
  const saved=await save(),initial=await page.locator('#view').textContent();
  for(const [id,key] of [['time-in',null],['time-right','ArrowRight'],['pitch-up','ArrowUp'],['axis-plus',null]]){
    const old=await page.locator('#view').textContent();
    if(key){await page.locator('#canvas').focus();await page.keyboard.press(key);}else await page.locator('#'+id).click();
    assert.notEqual(await page.locator('#view').textContent(),old,id);
  }
  assert.notEqual(await page.locator('#view').textContent(),initial);
  const old=await page.locator('#view').textContent(),m=await pt(.6,.5);
  await page.mouse.move(m.x,m.y);await page.mouse.wheel(0,180);
  await page.waitForFunction(v=>document.querySelector('#view').textContent!==v,old);
  assert.deepEqual(await save(),saved);
  await load(p);assert.deepEqual(await save(),p);
  await page.locator('#file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{"format":"bad","events":[]}')});
  await page.locator('#status[data-error=true]').waitFor();
  assert.deepEqual(await save(),p,'invalid import must not overwrite project');
  // Playback and seek use real Xen Audio oscillator scheduling, including curves.
  const fixture={events:[
    {id:'note',start:0,duration:3,amplitude:.12,pitchCurve:[{offsetSeconds:0,pitch:1200*Math.log2(330)}]},
    {id:'curve',start:.2,duration:3,amplitude:.12,pitchCurve:[
      {offsetSeconds:0,pitch:1200*Math.log2(220)},{offsetSeconds:3,pitch:1200*Math.log2(880)}]}]};
  await load(fixture);
  await page.evaluate(()=>{__trace.length=0;});
  await page.locator('#play').click();await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
  await page.waitForFunction(()=>__trace.filter(x=>x.method==='start').length>=2);
  assert.ok(await page.evaluate(()=>__trace.some(x=>x.method==='exponentialRampToValueAtTime'&&Math.abs(x.args[0]-880)<.001)));
  // Inject a known 250 ms output-clock lag without modifying oscillator scheduling.
  // Compare the actual DOM position against the synthetic audible clock.
  await page.locator('#stop').click();
  await page.evaluate(()=>{__trace.length=0;window.__testOutputDelay=.25;});
  await page.locator('#play').click();
  await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
  await page.waitForFunction(()=>{
    const start=__trace.find(x=>x.method==='start');
    return start&&__testAudio.currentTime-start.args[0]>.65;
  });
  const alignment=await page.evaluate(()=>{
    const anchor=__trace.find(x=>x.method==='start').args[0];
    return {shown:Number.parseFloat(document.querySelector('#position').textContent),
      expected:__testAudio.currentTime-anchor-.25,
      processing:__testAudio.currentTime-anchor};
  });
  close(alignment.shown,alignment.expected,.075);
  assert.ok(alignment.processing-alignment.shown>.15,'playhead must not use processing clock');
  console.log('PASS playhead follows synthetic output-clock lag: '+JSON.stringify(alignment));
  await page.locator('#stop').click();
  await page.evaluate(()=>{delete window.__testOutputDelay;window.__testReportedDelay=.23;__trace.length=0;});
  // Native oscillator scheduling with the misleading (but fresh) timestamp.
  await page.locator('#play').click();await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
  const readSync=()=>page.evaluate(()=>{
    const anchor=__trace.find(x=>x.method==='start').args[0],clip=document.querySelector('.xenroll-plot'),line=document.querySelector('.xenroll-playhead .playhead');
    const left=Number(clip.getAttribute('x')),width=Number(clip.getAttribute('width'));
    const start=Number(document.querySelector('#view-start').value),end=Number(document.querySelector('#view-end').value);
    return {processing:__testAudio.currentTime-anchor,shown:start+(Number(line.getAttribute('x1'))-left)/width*(end-start)};
  });
  await page.waitForFunction(()=>{const start=__trace.find(x=>x.method==='start');return start&&__testAudio.currentTime-start.args[0]>.26;});
  const early=await readSync();close(early.shown,Math.max(0,early.processing-.23),.075);
  assert.ok(early.processing-early.shown>.15,'fresh timestamp must not erase reported buffering');
  await page.waitForFunction(()=>{const start=__trace.find(x=>x.method==='start');return start&&__testAudio.currentTime-start.args[0]>.85;});
  const corrected=await readSync();close(corrected.shown,corrected.processing-.23,.075);
  await page.locator('#stop').click();
  await openCommands(page);await page.locator('#audio-sync summary').click();await page.locator('#sync-delay').fill('150');await page.locator('#apply-sync').click();
  assert.match(await page.locator('#sync-info').textContent(),/Extra delay: 150 ms/);
  await openCommands(page);await page.locator('#audio-sync summary').click();await page.evaluate(()=>{__trace.length=0;});
  await page.locator('#play').click();await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
  assert.equal(await page.locator('#sync-delay').isDisabled(),true);
  await page.waitForFunction(()=>{const start=__trace.find(x=>x.method==='start');return start&&__testAudio.currentTime-start.args[0]>1;});
  const calibrated=await readSync();close(calibrated.shown,calibrated.processing-.38,.075);
  await page.locator('#stop').click();await openCommands(page);await page.locator('#audio-sync summary').click();
  await page.locator('#sync-delay').fill('-100');await page.locator('#apply-sync').click();
  await openCommands(page);await page.locator('#audio-sync summary').click();await page.evaluate(()=>{__trace.length=0;});
  await page.locator('#play').click();await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
  await page.waitForFunction(()=>{const start=__trace.find(x=>x.method==='start');return start&&__testAudio.currentTime-start.args[0]>.65;});
  const advanced=await readSync();close(advanced.shown,advanced.processing-.13,.075);
  await page.locator('#stop').click();await openCommands(page);await page.locator('#audio-sync summary').click();await page.locator('#reset-sync').click();
  assert.equal(await page.locator('#sync-delay').inputValue(),'0');await openCommands(page);await page.locator('#audio-sync summary').click();
  assert.deepEqual(await save(),fixture,'device calibration must not alter project timing');
  console.log('PASS reported buffering cannot be erased by output timestamp; actual SVG playhead and extra delay: '+JSON.stringify({early,corrected,calibrated}));
  await page.evaluate(()=>{delete window.__testReportedDelay;__trace.length=0;});
  await page.locator('#play').click();
  await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
  await page.waitForFunction(()=>__trace.filter(x=>x.method==='start').length>=2);
  // Moving the ruler while playing cancels old events and schedules the remaining project.
  const r=await box();await page.mouse.click(r.x+(r.plotLeft+r.plotWidth*1.6/8)*r.width/1000,r.y+12*r.height/440);
  await page.waitForFunction(()=>__trace.filter(x=>x.method==='start').length>=4);
  const starts=await page.evaluate(()=>__trace.filter(x=>x.method==='start'));
  assert.ok(starts.slice(-2).some(x=>x.hz>400&&x.hz<450),'seek starts within original glide');
  await page.locator('#stop').click();assert.equal(await page.locator('#position').textContent(),'0.00 s');
  assert.equal(await page.locator('#play').isEnabled(),true);assert.equal(await page.locator('#pause').isDisabled(),true);
  await page.locator('#play').click();await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
  assert.equal(await page.locator('#play').isDisabled(),true);assert.equal(await page.locator('#pause').isEnabled(),true);
  await page.locator('#pause').click();await page.locator('#playback-status').filter({hasText:'Paused.'}).waitFor();
  assert.equal(await page.locator('#play').isEnabled(),true);assert.equal(await page.locator('#pause').isDisabled(),true);
  // Real browser integration: a distant future note must not allocate a node
  // before it enters the rolling window; pause/repeated seek invalidates old work.
  await page.locator('#stop').click();
  const distant={events:[
    {id:'near',start:0,duration:2,amplitude:.12,pitchCurve:[{offsetSeconds:0,pitch:1200*Math.log2(330)}]},
    {id:'far',start:10,duration:1,amplitude:.12,pitchCurve:[{offsetSeconds:0,pitch:1200*Math.log2(777)}]}]};
  await load(distant);
  await page.evaluate(()=>{__trace.length=0;});
  await page.locator('#play').click();
  await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
  await page.waitForFunction(()=>__trace.filter(x=>x.method==='start').length===1);
  assert.ok(await page.evaluate(()=>!__trace.some(x=>x.method==='start'&&Math.abs(x.hz-777)<.01)));
  await page.locator('#seek').evaluate(el=>{el.value='10.25';el.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.waitForFunction(()=>__trace.some(x=>x.method==='start'&&Math.abs(x.hz-777)<.01));
  await page.locator('#stop').click();
  await load(fixture);
  // A project without tonal references has no pitch guides; snapping cannot be
  // turned on silently and saving never adds a reference.
  await page.locator('#stop').click();
  const original=await save();
  assert.equal(await page.locator('.tonal-guide').count(),0);
  assert.equal(await page.locator('#tonal-snap-source').inputValue(),'off');
  const envelope=await saveDocument();
  assert.equal(envelope.format,PROJECT);assert.equal(envelope.pitchContext,null);assert.equal('reference' in envelope,false);
  assert.deepEqual(plain(envelope),original);
  await page.locator('#file').setInputFiles({name:'bad-ref.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({...wire(envelope),reference:{rootHz:220,periodCents:1200,showGuides:true,snapEnabled:false}}))});
  await page.locator('#status[data-error=true]').waitFor();
  assert.deepEqual(await saveDocument(),envelope);
  assert.deepEqual(errors,[]);
  console.log('PASS: no implicit pitch guides, one project format, unknown fields rejected without replacing the document.');
  await load(fixture);
  await page.locator('#play').click();
  await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
  await page.locator('#seek').evaluate(el=>{el.value='3.2';el.dispatchEvent(new Event('change',{bubbles:true}));});
  assert.equal(await page.locator('#play').isEnabled(),true);assert.equal(await page.locator('#pause').isDisabled(),true);
  assert.equal(await page.locator('#position').textContent(),'3.20 s');
  // A performance smoke test with 500 events / 5,000 pitch points. Measure
  // full load + fit and 12 view updates, not an audio hardware benchmark.
  const large={events:Array.from({length:500},(_,i)=>({
    id:'stress-'+i,start:(i%50)*.12,duration:.3,amplitude:.02,
    pitchCurve:Array.from({length:10},(_,j)=>({offsetSeconds:j*.03,pitch:1200*Math.log2(160+(i%12)*25+j)}))
  }))};
  let then=Date.now();await load(large);const loadMs=Date.now()-then;
  assert.equal(await paths.count(),500);
  then=Date.now();
  for(let i=0;i<6;i++){await page.locator('#time-in').click();await page.locator('#time-out').click();}
  const navMs=Date.now()-then;
  assert.deepEqual(await save(),large);
  assert.ok(loadMs<15000&&navMs<20000,'performance smoke budget exceeded');
  console.log('Performance smoke (500 events / 5000 points): load '+loadMs+' ms; 12 view updates '+navMs+' ms.');
  await load(fixture);
  assert.deepEqual(errors,[]);
  // Integrated large-project smoke: 5,000 events and 50,000 points.
  const big={events:Array.from({length:5000},(_,i)=>({
    id:'big-'+i,start:i*.1,duration:.12,amplitude:.02,
    pitchCurve:Array.from({length:10},(_,j)=>({offsetSeconds:j*.01,pitch:1200*Math.log2(220+(i%12)*20+j)}))
  }))};
  then=Date.now();await load(big);const bigLoad=Date.now()-then;
  assert.equal(await paths.count(),5000);
  then=Date.now();
  for(let i=0;i<4;i++)await page.locator('#time-in').click();
  const bigNav=Date.now()-then,visible=await paths.count();
  assert.ok(visible>0&&visible<2000,'viewport must cull distant events');
  assert.deepEqual(await save(),big);
  assert.ok(bigLoad<30000&&bigNav<30000,'large project smoke budget exceeded');
  console.log('Integrated benchmark (5000 events / 50000 points): load '+bigLoad+' ms; 4 zooms '+bigNav+' ms; visible '+visible+'.');
  await load(fixture);
  // Undo/redo and recovery exercise actual UI and persisted project envelopes.
  await load(fixture);
  await page.locator('#draw-tool').click();await page.locator('[data-tool=note]').click();
  await muteDrawing(page);
  await drag(await pt(.15,.35),await pt(.28,.35));
  assert.equal(await paths.count(),3);
  assert.match(await page.locator('#document-state').textContent(),/Unsaved/);
  await page.locator('#undo').click();assert.equal(await paths.count(),2);
  assert.match(await page.locator('#document-state').textContent(),/No changes/);
  await page.locator('#redo').click();assert.equal(await paths.count(),3);
  // Reject replacing unsaved work, including file imports from the OS picker.
  rejectNextConfirm=true;
  await page.locator('#file').setInputFiles({name:'other.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(wire(original)))});
  await page.locator('#status').filter({hasText:'Load cancelled'}).waitFor();
  assert.equal(await paths.count(),3);
  await page.locator('#recovery-status[data-state=saved]').waitFor();
  await page.reload();
  await openCommands(page);await page.locator('#recovery-menu summary').click();
  await page.locator('#restore-recovery').waitFor();
  await page.locator('#restore-recovery').click();
  await page.locator('#status').filter({hasText:'Working copy restored.'}).waitFor();
  assert.equal(await paths.count(),3);
  assert.match(await page.locator('#document-state').textContent(),/Unsaved/);
  assert.equal(await page.locator('#undo').isDisabled(),true);
  await saveDocument();
  assert.match(await page.locator('#document-state').textContent(),/No changes/);
  await page.locator('#recovery-status[data-state=saved]').waitFor();
  await page.reload();
  await openCommands(page);await page.locator('#recovery-menu summary').click();
  await page.locator('#discard-recovery').waitFor();
  await page.locator('#discard-recovery').click();
  assert.equal(await paths.count(),0);
  await page.locator('#restore-recovery').waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
  console.log('PASS undo/redo, dirty indicator, cancelled replacement, recovery reload, export baseline and explicit discard.');
  // Precision editing and incremental rendering: identical overlapping notes.
  const precisionProject={events:[
    {id:'one',start:1,duration:2,amplitude:.14,pitchCurve:[{offsetSeconds:0,pitch:1200*Math.log2(330)}]},
    {id:'two',start:1,duration:2,amplitude:.14,pitchCurve:[{offsetSeconds:0,pitch:1200*Math.log2(330)}]},
    {id:'third',start:4,duration:1,amplitude:.14,pitchCurve:[{offsetSeconds:0,pitch:1200*Math.log2(440)}]}]};
  await load(precisionProject);await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();
  const overlap=page.locator('[data-event-id="one"]');
  let d=await overlap.getAttribute('d');
  const [ax,ay,bx,by]=d.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi).map(Number);
  const cr=await box(),mid={x:cr.x+(ax+bx)/2*cr.width/1000,y:cr.y+(ay+by)/2*cr.height/440};
  await page.mouse.click(mid.x,mid.y);
  await openCommands(page,'selection-menu');
  assert.equal(await page.locator('#cycle-selection').isVisible(),true);
  const first=await page.locator('.event.selected').getAttribute('data-event-id');
  await page.locator('#cycle-selection').click();
  const second=await page.locator('.event.selected').getAttribute('data-event-id');
  assert.notEqual(first,second);
  await page.locator('#event-hz').fill('317.25');await page.locator('#event-start').fill('1.125');
  await page.locator('#event-duration').fill('2.25');await page.locator('#event-gain').fill('.2');
  await page.locator('#apply-event').click();await page.locator('#status').filter({hasText:'Event updated.'}).waitFor();
  await page.locator('[aria-controls=selection-menu]').click();
  const changed=(await save()).events.find(e=>e.id===second);
  close(2**(changed.pitchCurve[0].pitch/1200),317.25,1e-7);
  assert.equal(changed.start,1.125);assert.equal(changed.duration,2.25);assert.equal(changed.amplitude,.2);
  await page.locator('#undo').click();assert.deepEqual(await save(),precisionProject);
  await page.locator('#redo').click();
  const unaffected=await page.locator('[data-event-id="third"]').elementHandle();
  const grip=await page.locator('[data-left-resize-id]').boundingBox();
  await drag({x:grip.x+grip.width/2,y:grip.y+grip.height/2},
    {x:grip.x+grip.width/2-20,y:grip.y+grip.height/2});
  const afterLeft=(await save()).events.find(e=>e.id===second);
  assert.ok(afterLeft.start<changed.start);close(afterLeft.start+afterLeft.duration,changed.start+changed.duration,1e-8);
  assert.ok(await unaffected.evaluate(el=>el===document.querySelector('[data-event-id="third"]')));
  await page.locator('#canvas').focus();await page.keyboard.press('h');
  assert.equal(await page.locator('#canvas.pan').count(),1);
  const beforePan=await page.locator('#view').textContent();
  await drag(await pt(.65,.5),await pt(.4,.55));
  assert.notEqual(await page.locator('#view').textContent(),beforePan);
  // Cursor-anchored zoom keeps displayed time under a stationary pointer.
  const anchorPoint=await pt(.4,.5);await page.mouse.move(anchorPoint.x,anchorPoint.y);
  const read=()=>page.locator('#pointer-readout').textContent();
  const timeBefore=Number.parseFloat(await read());
  await page.keyboard.down('Control');await page.mouse.wheel(0,-120);await page.keyboard.up('Control');
  await page.mouse.move(anchorPoint.x+1,anchorPoint.y);await page.mouse.move(anchorPoint.x,anchorPoint.y);
  const timeAfter=Number.parseFloat(await read());close(timeAfter,timeBefore,.02);
  await openCommands(page);await page.locator('#master-volume').fill('0.35');
  assert.equal(await page.locator('#volume-value').textContent(),'35%');
  assert.deepEqual((await save()).events.find(e=>e.id===second),afterLeft);
  // Follow is opt-in; seeking into a distant region while playing brings it into view.
  await load(distant);for(let i=0;i<5;i++)await page.locator('#time-in').click();
  await openCommands(page);await page.locator('#follow-playhead').check();
  await page.locator('#seek').evaluate(el=>{el.value='10.25';el.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.locator('#play').click();await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
  await page.waitForFunction(()=>document.querySelector('.xenroll-playhead .playhead')!==null);
  await page.locator('#stop').click();await openCommands(page);await page.locator('#follow-playhead').uncheck();
  assert.deepEqual(errors,[]);
  console.log('PASS precision inspector, overlap cycling, left resize, retained SVG nodes, pan, anchored zoom, master volume and follow.');
  {
  // B.01.9a group selection: partial segments, reverse drag and atomic history.
  const groupFixture={events:[
    {id:'a',start:1,duration:1,amplitude:.14,pitchCurve:[{offsetSeconds:0,pitch:1200*Math.log2(330)}]},
    {id:'b',start:2,duration:1,amplitude:.14,pitchCurve:[{offsetSeconds:0,pitch:1200*Math.log2(440)},{offsetSeconds:.7,pitch:1200*Math.log2(495)}]},
    {id:'c',start:5,duration:1,amplitude:.14,pitchCurve:[{offsetSeconds:0,pitch:1200*Math.log2(330)}]}]};
  await load(groupFixture);await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();
  await muteDrawing(page);
  const selectedIds=()=>page.locator('.event.selected').evaluateAll(es=>es.map(e=>e.dataset.eventId).sort());
  // The fitted viewport spans 0–8 s. Start below/after A and B, end above/before.
  await drag(await pt(.45,.92),await pt(.06,.08));
  assert.deepEqual(await selectedIds(),['a','b']);
  assert.equal(await page.locator('#inspector').isHidden(),true);
  assert.equal(await page.locator('.handle').count(),0);
  assert.equal(await page.locator('#undo').isDisabled(),true);
  assert.match(await page.locator('#document-state').textContent(),/No changes/);
  const centerOf=async id=>{
    const d=await page.locator('[data-event-id="'+id+'"]').getAttribute('d');
    const [x1,y1,x2,y2]=d.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi).map(Number);
    const r=await box();return {x:r.x+(x1+x2)/2*r.width/1000,y:r.y+(y1+y2)/2*r.height/440};
  };
  let aMid=await centerOf('a');const cMid=await centerOf('c');
  await page.mouse.move((await pt(.60,.10)).x,(await pt(.60,.10)).y);await page.mouse.down();
  const cancelPoint=await pt(.90,.90);await page.mouse.move(cancelPoint.x,cancelPoint.y,{steps:5});
  await page.keyboard.press('Escape');await page.mouse.up();
  assert.deepEqual(await selectedIds(),['a','b']);assert.equal(await page.locator('.marquee').count(),0);
  await page.keyboard.down('Shift');await drag(await pt(.60,.10),await pt(.90,.90));await page.keyboard.up('Shift');
  assert.deepEqual(await selectedIds(),['a','b','c']);
  await page.keyboard.down('Shift');await page.mouse.click(cMid.x,cMid.y);await page.keyboard.up('Shift');
  assert.deepEqual(await selectedIds(),['a','b']);
  await page.keyboard.down('Shift');await page.mouse.click(cMid.x,cMid.y);await page.keyboard.up('Shift');
  assert.deepEqual(await selectedIds(),['a','b','c']);
  await page.keyboard.down('Shift');await page.mouse.click(cMid.x,cMid.y);await page.keyboard.up('Shift');
  assert.deepEqual(await selectedIds(),['a','b']);
  // Escape during a group drag restores geometry and selection, with no edit.
  // Selection changes can move the layout: measure the event again before each drag.
  aMid=await centerOf('a');
  await page.mouse.move(aMid.x,aMid.y);await page.mouse.down();
  await page.mouse.move(aMid.x+40,aMid.y-20,{steps:4});await page.keyboard.press('Escape');await page.mouse.up();
  assert.deepEqual(await selectedIds(),['a','b']);assert.equal(await page.locator('#undo').isDisabled(),true);
  assert.deepEqual(await save(),groupFixture);
  aMid=await centerOf('a');
  await drag(aMid,{x:aMid.x+40,y:aMid.y-20});
  assert.match(await page.locator('#undo').getAttribute('aria-label'),/Move 2 events/);
  assert.equal(await page.locator('#edit-action').textContent(),'Move 2 events');
  const groupMoved=await save();
  const dt=groupMoved.events[0].start-groupFixture.events[0].start,dp=groupMoved.events[0].pitchCurve[0].pitch-groupFixture.events[0].pitchCurve[0].pitch;
  assert.ok(dt>0&&dp>0);close(groupMoved.events[1].start-groupFixture.events[1].start,dt,1e-8);
  close(groupMoved.events[1].pitchCurve[1].pitch-groupFixture.events[1].pitchCurve[1].pitch,dp,1e-8);
  assert.deepEqual(groupMoved.events[2],groupFixture.events[2]);
  await page.locator('#undo').click();assert.deepEqual(await save(),groupFixture);
  assert.match(await page.locator('#redo').getAttribute('aria-label'),/Move 2 events/);
  await page.locator('#redo').click();assert.deepEqual(await save(),groupMoved);
  // Editing shortcuts work on button focus; Space activates the focused button.
  await page.locator('#undo').focus();await page.keyboard.press('Delete');
  assert.equal(await paths.count(),1);assert.equal(await page.locator('#edit-action').textContent(),'Delete 2 events');
  await page.locator('#undo').click();assert.deepEqual(await save(),groupMoved);
  await editCommand(page,'select-all');assert.deepEqual(await selectedIds(),['a','b','c']);
  await editCommand(page,'delete');assert.equal(await paths.count(),0);
  await page.locator('#undo').click();assert.deepEqual(await save(),groupMoved);
  await page.locator('#save').focus();await page.keyboard.press('Control+a');
  assert.deepEqual(await selectedIds(),['a','b','c']);
  await page.keyboard.press('Escape');assert.deepEqual(await selectedIds(),[]);
  await page.locator('#save').focus();
  const keyboardSave=page.waitForEvent('download');await page.keyboard.press('Space');await keyboardSave;
  assert.notEqual(await page.locator('#playback-status').textContent(),'Playing.');
  await page.locator('#canvas').focus();await page.keyboard.press('Space');
  await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
  await page.keyboard.press('Space');await page.locator('#playback-status').filter({hasText:'Paused.'}).waitFor();
  await page.keyboard.press('Home');assert.equal(await page.locator('#position').textContent(),'0.00 s');
  await page.locator('#view-start').focus();await page.keyboard.press('Control+a');
  assert.deepEqual(await selectedIds(),[]);assert.deepEqual(errors,[]);
  console.log('PASS marquee, additive selection, select all, atomic group move/delete, gesture cancellation, transaction labels and keyboard focus.');
  }
  // B.01.9b document grouping, precise viewport, axis wheels and ruler scrub.
  {
    await load(distant);await page.locator('#stop').click();
    const layout=await page.evaluate(()=>{
      const commands=document.querySelector('#commands');
      const files=commands.querySelector('#file-menu'),recovery=commands.querySelector('#more-menu #recovery-menu'),canvas=document.querySelector('#canvas').getBoundingClientRect();
      const time=document.querySelector('.time-axis-controls').getBoundingClientRect(),pitch=document.querySelector('.pitch-axis-controls').getBoundingClientRect();
      const bottom=document.querySelector('.roll-controls');
      return {grouped:['undo','redo','play','pause','stop'].every(id=>bottom.contains(document.getElementById(id)))&&['save','load','new-project','midi-export'].every(id=>files.querySelector('#'+id))&&
        ['restore-recovery','discard-recovery'].every(id=>recovery.querySelector('#'+id))&&
        ['edit-action','document-state','recovery-status'].every(id=>document.querySelector(':is(.command-line,.mixer-row) #'+id)),
        timeAbove:time.bottom<=canvas.top+.5,pitchLeft:pitch.right<=canvas.left+.5,
        overflow:document.documentElement.scrollWidth>innerWidth,canvasHeight:canvas.height,canvasTop:canvas.top};
    });
    assert.ok(layout.grouped&&layout.timeAbove&&layout.pitchLeft&&!layout.overflow);
    assert.ok(layout.canvasHeight>=300);console.log('Desktop layout diagnostic: '+JSON.stringify(layout));
    const axes=await page.evaluate(()=>{
      const r=id=>document.getElementById(id).getBoundingClientRect(),c=r('canvas'),clip=document.querySelector('.xenroll-plot');
      const top=c.top+Number(clip.getAttribute('y'))*c.height/440,bottom=top+Number(clip.getAttribute('height'))*c.height/440;
      const center=id=>{const a=r(id);return (a.top+a.bottom)/2;};
      const track=r('pitch-navigator'),time=r('time-navigator');
      return {high:center('view-high')-top,low:center('view-low')-bottom,pitchTop:track.top-top,pitchBottom:track.bottom-bottom,
       timeAbove:time.bottom<=c.top+.5,rangeActionsHidden:document.querySelector('.viewport-apply').hidden,
       pitchTicks:[...document.querySelectorAll('[data-axis-tick=pitch]')].map(el=>Number(el.textContent)),
       bounds:[Number(document.querySelector('#view-low').value),Number(document.querySelector('#view-high').value)]};
    });
    assert.ok(Math.abs(axes.high)<2&&Math.abs(axes.low)<2&&Math.abs(axes.pitchTop)<2&&Math.abs(axes.pitchBottom)<2);
    assert.ok(axes.timeAbove&&axes.rangeActionsHidden);
    assert.ok(axes.pitchTicks.every(v=>v>axes.bounds[0]&&v<axes.bounds[1]));
    console.log('Compact axes diagnostic: '+JSON.stringify(axes));
    assert.equal(await page.locator('#fit-selection').isDisabled(),true);
    const fillRanges=async (a,b,c,d)=>{
      for(const [id,value] of [['view-start',a],['view-end',b],['view-low',c],['view-high',d]])await page.locator('#'+id).fill(String(value));
    };
    const input=async id=>Number(await page.locator('#'+id).inputValue());
    await fillRanges(9.5,12.5,500,1000);await page.locator('#apply-view').click();
    close(await input('view-start'),9.5,1e-8);close(await input('view-end'),12.5,1e-8);
    close(await input('view-low'),500,1e-8);close(await input('view-high'),1000,1e-8);
    assert.equal(await paths.count(),1);assert.equal(await page.locator('#undo').isDisabled(),true);
    const rangeBefore=await page.locator('#view').textContent();
    await fillRanges(9.5,12.5,1000,500);await page.locator('#apply-view').click();
    await page.locator('#status[data-error=true]').filter({hasText:'Pitch range'}).waitFor();
    assert.equal(await page.locator('#view').textContent(),rangeBefore);
    await page.locator('#reset-view').click();close(await input('view-low'),500,1e-8);
    await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();
    await page.locator('#canvas').scrollIntoViewIfNeeded();
    const far=page.locator('[data-event-id="far"]'),d=await far.getAttribute('d');
    const [ax,ay,bx,by]=d.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi).map(Number);
    const b=await box();await page.mouse.click(b.x+(ax+bx)/2*b.width/1000,b.y+(ay+by)/2*b.height/440);
    assert.equal(await page.locator('#fit-selection').isEnabled(),true);
    await page.locator('[aria-controls=view-menu]').click();await page.locator('#fit-selection').click();
    assert.ok(await input('view-start')>9);assert.ok(await input('view-end')>11);
    assert.equal(await paths.count(),1);
    await page.locator('[aria-controls=view-menu]').click();await page.locator('#fit').click();assert.equal(await paths.count(),2);assert.equal(await input('view-start'),0);
    assert.equal(await page.locator('#undo').isDisabled(),true);
    // Axis wheel navigation affects only its own coordinate.
    await page.locator('#canvas').scrollIntoViewIfNeeded();
    let r=await box(),oldPitch=await input('view-low'),oldTime=await input('view-start');
    await page.mouse.move(r.x+r.width*.6,r.y+12*r.height/440);await page.mouse.wheel(0,120);
    await page.waitForFunction(v=>Number(document.querySelector('#view-start').value)>v,oldTime);
    close(await input('view-low'),oldPitch,1e-8);
    oldTime=await input('view-start');oldPitch=await input('view-low');r=await box();
    await page.mouse.move(r.x+r.plotLeft*r.width/2000,r.y+r.height*.5);await page.mouse.wheel(0,-120);
    await page.waitForFunction(v=>Number(document.querySelector('#view-low').value)>v,oldPitch);
    close(await input('view-start'),oldTime,1e-8);
    await page.locator('[aria-controls=view-menu]').click();await page.locator('#fit').click();
    // Ruler seeks in Pan mode as well; drag preview and cancel restore position.
    await page.locator('#canvas').press('h');await page.locator('#canvas').scrollIntoViewIfNeeded();
    const ruler=async f=>{const r=await box();return {x:r.x+(r.plotLeft+r.plotWidth*f)*r.width/1000,y:r.y+12*r.height/440};};
    let a=await ruler(.1),z=await ruler(.3);
    await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(z.x,z.y,{steps:5});
    close(Number.parseFloat(await page.locator('#position').textContent()),(await input('view-end'))*.3,.04);
    await page.keyboard.press('Escape');await page.mouse.up();
    assert.equal(await page.locator('#position').textContent(),'0.00 s');
    a=await ruler(.1);z=await ruler(.3);await drag(a,z);
    close(Number.parseFloat(await page.locator('#position').textContent()),(await input('view-end'))*.3,.04);
    assert.equal(await page.locator('#playback-status').textContent(),'Position set.');
    assert.equal(await page.locator('#edit-action').textContent(),'No editing actions');
    await page.locator('#play').click();await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
    assert.equal(await page.locator('#edit-action').textContent(),'No editing actions');
    await page.locator('#stop').click();assert.deepEqual(await save(),distant);
    assert.deepEqual(errors,[]);
    console.log('PASS document grouping, exact viewport validation, fit selection/all, axis wheels, ruler scrub/cancel and independent status.');
  }
  // B.01.9c/d: persistent properties and independent viewport navigation.
  {
    await load(distant);await page.locator('#stop').click();
    const read=async id=>Number(await page.locator('#'+id).inputValue());
    const before=await saveDocument();
    // Fit Time must fill the entire extent, and subsequent zoom must preserve it.
    await page.locator('#fit-time').click();
    const extent=Number(await page.locator('#time-navigator').getAttribute('data-extent'));
    close(extent,await read('view-end'),1e-8);
    assert.equal(await page.locator('#time-navigator .navigator-window').evaluate(el=>el.style.width),'100%');
    await page.locator('#time-in').click();
    assert.equal(Number(await page.locator('#time-navigator').getAttribute('data-extent')),extent);
    await page.locator('#time-out').click();
    for(const [id,v] of [['view-start',2],['view-end',6],['view-low',110],['view-high',880]])await page.locator('#'+id).fill(String(v));
    await page.locator('#apply-view').click();
    const geometry=await page.evaluate(()=>{
      const c=document.querySelector('#canvas').getBoundingClientRect(),clip=document.querySelector('.xenroll-plot');
      return {gutter:Number(clip.getAttribute('x'))*c.width/1000,canvasWidth:c.width,canvasHeight:c.height,overflow:document.documentElement.scrollWidth>innerWidth,
        panel:!!document.querySelector('.menu-set[open]'),
        reference:!!document.querySelector('#tuning-more #tonal-panel'),
        recovery:!document.querySelector('#recovery-menu').open};
    });
    assert.ok(!geometry.overflow&&!geometry.panel&&geometry.reference&&geometry.recovery);
    // The top is the name with playback, and the tabs under it. Nothing is a persistent sidebar.
    const viewport=page.viewportSize();
    await page.setViewportSize({width:1700,height:900});
    const compact=await page.evaluate(()=>{
      const a=document.querySelector('.command-line'),b=document.querySelector('#commands');
      const main=document.querySelector('.workspace'),editor=document.querySelector('.editor');
      const rect=e=>e.getBoundingClientRect();
      return {primaryHeight:rect(a).height,editingHeight:rect(b).height,
        fullWidth:Math.abs(rect(main).width-rect(editor).width)<2,
        overflow:document.documentElement.scrollWidth>innerWidth,
        propertiesInToolbar:!!b.querySelector('#note-values')};
    });
    assert.ok(compact.primaryHeight<=80&&compact.editingHeight<=48,JSON.stringify(compact));
    assert.ok(compact.fullWidth&&!compact.overflow&&compact.propertiesInToolbar,JSON.stringify(compact));
    await page.setViewportSize(viewport);
    close(geometry.gutter,56,1);
    const timeStart=await read('view-start'),span=await read('view-end')-timeStart,low=await read('view-low');
    const thumb=page.locator('#time-navigator .navigator-body');
    await thumb.scrollIntoViewIfNeeded();
    const r=await thumb.boundingBox(),track=await page.locator('#time-navigator').boundingBox();
    const a={x:r.x+r.width/2,y:r.y+r.height/2};
    await drag(a,{x:a.x+track.width*.1,y:a.y});
    assert.ok(await read('view-start')>timeStart);
    close(await read('view-end')-await read('view-start'),span,1e-7);close(await read('view-low'),low,1e-7);
    const right=page.locator('#time-navigator [data-nav-part=high]');await right.scrollIntoViewIfNeeded();
    const e=await right.boundingBox();await drag({x:e.x+e.width/2,y:e.y+e.height/2},{x:e.x+e.width/2+track.width*.05,y:e.y+e.height/2});
    assert.ok(await read('view-end')-await read('view-start')>span);
    const pitchLow=await read('view-low'),ratio=await read('view-high')/pitchLow,oldTime=await read('view-start');
    await page.locator('#pitch-navigator .navigator-body').focus();await page.keyboard.press('ArrowUp');
    assert.ok(await read('view-low')>pitchLow);close(await read('view-high')/await read('view-low'),ratio,1e-7);
    close(await read('view-start'),oldTime,1e-8);
    const previousLow=await read('view-low');
    await page.locator('#fit-time').click();assert.equal(await read('view-start'),0);close(await read('view-low'),previousLow,1e-7);
    const beforeTime=await read('view-end');await page.locator('[aria-controls=view-menu]').click();await page.locator('#fit-pitch').click();close(await read('view-end'),beforeTime,1e-7);
    if(!await page.locator('#seek').isVisible())await page.locator('[aria-controls=view-menu]').click();
    await page.locator('#seek').fill('20');await page.locator('#seek').press('Tab');
    await page.locator('#center-playhead').click();
    const start=await read('view-start'),end=await read('view-end');close((start+end)/2,20,1e-7);
    await page.locator('#stop').click();assert.equal(await page.locator('#position').textContent(),'0.00 s');
    await page.locator('[aria-controls=view-menu]').click();await page.locator('#reset-camera').click();close(await read('view-start'),0,1e-8);close(await read('view-end'),8,1e-8);
    await page.locator('[aria-controls=view-menu]').click();await page.locator('#fit').click();
    await editCommand(page,'select-all');assert.match(await page.locator('#selection-summary').textContent(),/2 events/);
    assert.equal(await page.locator('#add-option').isHidden(),true,'desktop must use Shift without a redundant checkbox');
    assert.equal(await page.locator('#inspector').isHidden(),true);
    const prior=await box();await page.locator('#note-values > summary').click();
    assert.equal(await page.locator('#selection-summary').isVisible(),true);
    close((await box()).width,prior.width,1);
    await page.locator('#note-values > summary').click();
    await page.locator('#canvas').focus();await page.keyboard.press('Escape');
    assert.deepEqual(await saveDocument(),before);
    assert.equal(await page.locator('#undo').isDisabled(),true);
    console.log('PASS viewport navigator pan/resize/keyboard, independent fitting, locate/reset, contextual properties and project integrity: '+JSON.stringify(geometry));
  }
  // B.01.9e: focused workflow, cancelled drafts and selection while playing.
  {
    await load(distant);await page.locator('#stop').click();
    assert.equal(await page.locator('#time-left').isHidden(),true);
    assert.equal(await page.locator('#pitch-up').isHidden(),true);
    await openCommands(page);await page.locator('#shortcuts summary').click();assert.match(await page.locator('#shortcuts').textContent(),/Space/);
    await openCommands(page);await page.locator('#shortcuts summary').click();
    const before=await saveDocument(),height=(await box()).height;
    await page.locator('#focus-canvas').click();
    await page.waitForFunction(h=>document.querySelector('#canvas').getBoundingClientRect().height>h,height);
    assert.equal(await page.locator('#menu-tabs').isHidden(),true);
    await page.keyboard.press('Shift+f');assert.equal(await page.locator('#menu-tabs').isVisible(),true);
    if(!await page.locator('#seek').isVisible())await page.locator('[aria-controls=view-menu]').click();
    await page.locator('#seek').fill('5');await page.locator('#seek').press('Enter');
    assert.equal(await page.locator('#position').textContent(),'5.00 s');
    if(!await page.locator('#seek').isVisible())await page.locator('[aria-controls=view-menu]').click();
    await page.locator('#seek').fill('9');await page.locator('#seek').press('Escape');
    assert.equal(await page.locator('#position').textContent(),'5.00 s');
    await page.locator('#view-start').fill('3');await page.locator('#view-start').press('Escape');
    assert.equal(Number(await page.locator('#view-start').inputValue()),0);
    await editCommand(page,'select-all');
    await page.locator('#draw-tool').click();await page.locator('[data-tool=note]').click();
    assert.equal(await page.locator('.event.selected').count(),2);
    const a=await pt(.3,.4),b=await pt(.5,.4);
    await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(b.x,b.y,{steps:4});
    await page.keyboard.press('Escape');await page.mouse.up();
    assert.equal(await page.locator('.event.selected').count(),2);
    assert.deepEqual(await saveDocument(),before);
    await page.locator('#stop').click();
    await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();
    await page.locator('#play').click();await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
    await page.locator('#canvas').scrollIntoViewIfNeeded();
    const r=await box(),d=await page.locator('[data-event-id="near"]').getAttribute('d');
    const [ax,ay,bx,by]=d.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi).map(Number);
    await page.mouse.click(r.x+(ax+bx)/2*r.width/1000,r.y+(ay+by)/2*r.height/440);
    assert.equal(await page.locator('#pause').isEnabled(),true,'selection alone must not pause playback');
    await page.locator('#stop').click();
    await page.locator('[aria-controls=selection-menu]').click();
    await page.locator('#event-duration').fill('9');await page.locator('#event-duration').press('Escape');
    close(Number(await page.locator('#event-duration').inputValue()),2,1e-8);
    await page.locator('[aria-controls=selection-menu]').click();
    assert.deepEqual(await saveDocument(),before);
    assert.equal(await page.locator('#undo').isDisabled(),true);
    console.log('PASS focus canvas, shortcut reference, input cancel, preserved selection and non-disruptive selection during playback.');
  }
  // B.01.9e live grid coordinates and non-intercepting contextual help.
  {
    await load(distant);await page.locator('#stop').click();
    await page.locator('#draw-tool').click();await page.locator('[data-tool=note]').click();
    await page.locator('#canvas').scrollIntoViewIfNeeded();
    const before=await saveDocument();
    const read=async id=>Number(await page.locator('#'+id).inputValue());
    const s=await read('view-start'),end=await read('view-end'),lo=await read('view-low'),hi=await read('view-high');
    await page.locator('#canvas').scrollIntoViewIfNeeded();
    const p=await pt(.35,.5);await page.mouse.move(p.x,p.y);
    await page.locator('.xenroll-tip').waitFor();
    close(Number.parseFloat(await page.locator('.xenroll-tip .tip-time').textContent()),s+(end-s)*.35,.04);
    close(Number.parseFloat(await page.locator('.xenroll-tip .tip-pitch').textContent()),Math.sqrt(lo*hi),3);
    const geometry=await page.locator('.xenroll-tip').evaluate(el=>{
      const r=el.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight,pointerEvents:getComputedStyle(el).pointerEvents};
    });
    assert.ok(geometry.left>=0&&geometry.top>=0&&geometry.right<=geometry.width+.5&&geometry.bottom<=geometry.height+.5);
    assert.equal(geometry.pointerEvents,'none');
    const second=await pt(.7,.25);await page.mouse.move(second.x,second.y);
    assert.ok(Number.parseFloat(await page.locator('.xenroll-tip .tip-time').textContent())>s+(end-s)*.6);
    await page.locator('#play').hover();await page.locator('.xenroll-tip').waitFor({state:'hidden'});
    await page.locator('#control-tooltip').waitFor();
    assert.match(await page.locator('#control-tooltip').textContent(),/Play or resume.*Space/);
    await page.locator('#stop').hover();
    await page.locator('#control-tooltip').filter({hasText:'Home'}).waitFor();
    await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').hover();
    await page.locator('#control-tooltip').filter({hasText:'Shift'}).waitFor();
    await page.keyboard.press('Escape');await page.locator('#control-tooltip').waitFor({state:'hidden'});
    // Keyboard-accessible descriptions, without changing the control's name.
    await page.locator('#play').focus();await page.keyboard.press('Shift+Tab');
    await page.locator('#control-tooltip').filter({hasText:'Home'}).waitFor();
    assert.equal(await page.locator('#stop').getAttribute('aria-describedby'),'control-tooltip');
    await page.locator('#canvas').scrollIntoViewIfNeeded();
    const nearEdge=await pt(.99,.98);await page.mouse.move(nearEdge.x,nearEdge.y);
    await page.locator('.xenroll-tip').waitFor();
    const hit=await page.evaluate(({x,y})=>document.querySelector('#canvas').contains(document.elementFromPoint(x,y)),nearEdge);
    assert.equal(hit,true);
    await page.locator('#stop').click();
    assert.deepEqual(await saveDocument(),before);assert.deepEqual(errors,[]);
    console.log('PASS live frequency/time pointer tooltip, viewport bounds, control hover help, shortcut descriptions and keyboard focus.');
  }
  // Touch-only browser: actual touch events, no mouse emulation.
  // Just wider than a phone, where the tools are. A phone has the hand tool instead (phone-browser.mjs).
  const touch=await browser.newPage({viewport:{width:620,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2,acceptDownloads:true});
  const touchErrors=[];touch.on('pageerror',e=>touchErrors.push(e.message));
  await touch.goto(url);
  await touch.locator('#status').filter({hasText:'Ready.'}).waitFor();
  await loadEmpty(touch);await showBars(touch);
  assert.ok(await touch.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  // Toolbars wrap and selection/history text changes their height on narrow
  // screens. Never reuse viewport coordinates across independent gestures.
  const canvas=touch.locator('#canvas');
  const freshBox=async()=>{
    await canvas.scrollIntoViewIfNeeded();
    const b=await canvas.boundingBox();
    assert.ok(b&&b.width>0&&b.height>0,'touch canvas must be visible');
    const p=await touch.locator('.xenroll-plot').evaluate(el=>({left:Number(el.getAttribute('x')),width:Number(el.getAttribute('width'))}));
    return {...b,plotLeft:p.left,plotWidth:p.width};
  };
  const toPoint=(b,t,p)=>({x:b.x+(b.plotLeft+t*b.plotWidth)*b.width/1000,y:b.y+(28+p*390)*b.height/440});
  const pointsFor=async pairs=>{const b=await freshBox();return pairs.map(([t,p])=>toPoint(b,t,p));};
  const initialBox=await freshBox();
  const eventPoint=async (locator,fraction=.5)=>{
    const b=await freshBox();
    const d=await locator.getAttribute('d');
    const [ax,ay,bx,by]=d.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi).map(Number);
    return {x:b.x+(ax+(bx-ax)*fraction)*b.width/1000,y:b.y+(ay+(by-ay)*fraction)*b.height/440};
  };
  const inspectPoint=pos=>touch.evaluate(({x,y})=>{
    const el=document.elementFromPoint(x,y);
    const canvas=document.querySelector('#canvas'),r=canvas.getBoundingClientRect();
    return {x,y,canvas:{x:r.x,y:r.y,width:r.width,height:r.height},
      target:el?.tagName??null,hit:el?.closest('[data-hit-id]')?.getAttribute('data-hit-id')??null,
      inCanvas:!!el&&canvas.contains(el),scrollY:scrollY};
  },pos);
  const client=await touch.context().newCDPSession(touch);
  async function stroke(points,cancel=false){
    await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[points[0]]});
    for(const v of points.slice(1))await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[v]});
    await client.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
  }
  await stroke(await pointsFor([[.1,.4],[.2,.4],[.4,.4]]));
  await touch.locator('#draw-tool').tap();await touch.locator('[data-tool=curve]').tap();
  await stroke(await pointsFor([[.2,.6],[.3,.3],[.5,.5]]));
  assert.equal(await touch.locator('.xenroll-notes .event:not(.draft)').count(),2);
  await stroke(await pointsFor([[.5,.3],[.7,.2]]),true);
  assert.equal(await touch.locator('.xenroll-notes .event:not(.draft)').count(),2);
  assert.equal(await touch.locator('.draft').count(),0);
  await touch.locator('#draw-tool').tap();await touch.locator('[data-tool=select]').tap();
  const notePath=touch.locator('.xenroll-notes .event:not(.draft)').first();
  const noteId=await notePath.getAttribute('data-event-id');
  const geometryBefore=await touch.locator('.xenroll-notes .event:not(.draft)').evaluateAll(es=>es.map(e=>[e.dataset.eventId,e.getAttribute('d')]));
  // Record the previous failed test's original coordinate against the live DOM.
  const stale=await inspectPoint(toPoint(initialBox,.18,.4));
  // The glide crosses the note near its midpoint. Tap the unobscured
  // first quarter, before the glide starts, in the current canvas bounds.
  const pos=await eventPoint(notePath,.25),fresh=await inspectPoint(pos);
  console.log('Touch coordinate diagnostic: '+JSON.stringify({initialBox,stale,fresh,expected:noteId}));
  assert.ok(fresh.inCanvas,'fresh touch target must be on canvas');
  assert.equal(fresh.hit,noteId,'fresh touch target must be the actual note hit path');
  await touch.touchscreen.tap(pos.x,pos.y);
  assert.deepEqual(await touch.locator('.event.selected').evaluateAll(es=>es.map(e=>e.dataset.eventId)),[noteId]);
  assert.equal(await touch.locator('#delete').isEnabled(),true);
  assert.deepEqual(await touch.locator('.xenroll-notes .event:not(.draft)').evaluateAll(es=>es.map(e=>[e.dataset.eventId,e.getAttribute('d')])),geometryBefore);
  console.log('PASS touch single-event selection with current canvas geometry and unchanged event paths.');
  await touch.locator('[aria-controls=selection-menu]').tap();
  await touch.locator('#transform-controls > summary').tap();await touch.locator('#transform-kind').selectOption('cents');await touch.locator('#transform-cents').fill('37.125');
  await touch.locator('#transform-prepare').tap();await touch.locator('#transform-preview').waitFor();
  assert.ok(await touch.locator('[data-transform-ghost]').count()>0);await touch.locator('#transform-cancel').tap();assert.equal(await touch.locator('[data-transform-ghost]').count(),0);
  await touch.locator('#transform-prepare').tap();await touch.locator('#transform-apply').tap();assert.notDeepEqual(await touch.locator('.xenroll-notes .event:not(.draft)').evaluateAll(es=>es.map(e=>[e.dataset.eventId,e.getAttribute('d')])),geometryBefore);
  await touch.locator('#undo').tap();assert.deepEqual(await touch.locator('.xenroll-notes .event:not(.draft)').evaluateAll(es=>es.map(e=>[e.dataset.eventId,e.getAttribute('d')])),geometryBefore);
  await openCommands(touch,'selection-menu');
  await touch.locator('#transform-controls > summary').tap();await touch.locator('[aria-controls=selection-menu]').tap();console.log('PASS touch transformation preview, cancel, apply and undo.');
  await editCommand(touch,'delete',true);
  assert.equal(await touch.locator('.xenroll-notes .event:not(.draft)').count(),1);
  await touch.locator('#play').tap();
  await touch.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
  await touch.locator('#stop').tap();
  await touch.locator('#draw-tool').tap();await touch.locator('[data-tool=note]').tap();
  const tb2=await freshBox();
  const touchPoint=t=>({x:tb2.x+(tb2.plotLeft+t*tb2.plotWidth)*tb2.width/1000,y:tb2.y+212*tb2.height/440});
  await stroke([touchPoint(.5),touchPoint(.6),touchPoint(.7)]);
  // The previous two CI attempts timed out here. Settle the scroll from
  // the canvas to the toolbar before the trusted tap; never synthesize a
  // click or substitute a desktop action for the touch export.
  await openCommands(touch,'file-menu');await touch.locator('#save').scrollIntoViewIfNeeded();
  await touch.evaluate(async()=>{
    let stable=0,prior='';
    for(let frame=0;frame<120;frame++){
      await new Promise(requestAnimationFrame);
      const r=document.querySelector('#save').getBoundingClientRect();
      const key=[r.x,r.y,r.width,r.height,scrollX,scrollY].join(',');
      stable=key===prior?stable+1:0;prior=key;
      if(stable>=4)return;
    }
    throw Error('Save control did not settle after scrolling');
  });
  await touch.evaluate(()=>{
    window.__touchExportTrace=[];
    for(const name of ['pointerdown','pointerup','touchstart','touchend','click'])document.addEventListener(name,e=>{
      const target=e.target.closest?.('#save')?'save':e.target.tagName;
      window.__touchExportTrace.push({name,target,trusted:e.isTrusted,pointer:e.pointerType??null});
    },{capture:true});
  });
  let td,exportCount=0;const countExport=()=>exportCount++;touch.on('download',countExport);
  try{
    [td]=await Promise.all([touch.waitForEvent('download'),touch.locator('#save').tap()]);
    await touch.locator('#status').filter({hasText:'Project export requested.'}).waitFor();
  }catch(error){
    console.log('Touch export diagnostic: '+JSON.stringify(await touch.evaluate(()=>({trace:window.__touchExportTrace,status:document.querySelector('#status').textContent,scrollY,active:document.activeElement?.id}))));
    throw error;
  }
  assert.ok(await touch.evaluate(()=>window.__touchExportTrace.some(x=>x.name==='pointerup'&&x.pointer==='touch'&&x.target==='save'&&x.trusted)),'export must be activated by a trusted touch release');
  const touchFile=view(JSON.parse(await readFile(await td.path(),'utf8')));
  assert.equal(exportCount,1,'one tap must export exactly one file');touch.off('download',countExport);
  assert.equal(touchFile.music.events.length,2);assert.equal(touchFile.music.events.at(-1).anchor,'seconds');
  // Select all and additive toggle are available without a hardware keyboard.
  await editCommand(touch,'select-all',true);
  assert.equal(await touch.locator('.event.selected').count(),2);
  assert.equal(await touch.locator('#inspector').isHidden(),true);
  await editCommand(touch,'delete',true);assert.equal(await touch.locator('.xenroll-notes .event:not(.draft)').count(),0);
  await touch.locator('#undo').tap();assert.equal(await touch.locator('.xenroll-notes .event:not(.draft)').count(),2);
  await stroke(await pointsFor([[.95,.98],[.03,.03]]));
  assert.equal(await touch.locator('.event.selected').count(),2);
  assert.equal(await touch.locator('#add-option').count(),0);
  assert.equal(await touch.locator('#quick-count').textContent(),'2 selected');
  const removeTarget=touch.locator('.event.selected').first();
  const removeId=await removeTarget.getAttribute('data-event-id'),removePos=await eventPoint(removeTarget);
  const toggleTarget=await inspectPoint(removePos);
  assert.equal(toggleTarget.hit,removeId,'additive tap must hit selected event');
  await touch.touchscreen.tap(removePos.x,removePos.y);
  assert.equal(await touch.locator('.event.selected').evaluateAll((es,id)=>es.some(e=>e.dataset.eventId===id),removeId),false);
  assert.equal(await touch.locator('.event.selected').count(),1);
  await touch.touchscreen.tap(removePos.x,removePos.y);
  assert.equal(await touch.locator('.event.selected').count(),2);
  console.log('PASS touch select all, group delete/undo, marquee and additive selection.');
  await touch.locator('#canvas').press('h');
  const panBefore=await touch.locator('#view').textContent();
  await stroke(await pointsFor([[.65,.45],[.45,.55]]));
  const pb=await freshBox();
  const pp=(x,y)=>({x:pb.x+pb.width*x,y:pb.y+pb.height*y});
  assert.notEqual(await touch.locator('#view').textContent(),panBefore);
  const pinchBefore=await touch.locator('#view').textContent();
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...pp(.4,.4),id:1},{...pp(.6,.6),id:2}]});
  await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...pp(.25,.25),id:1},{...pp(.75,.75),id:2}]});
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  assert.notEqual(await touch.locator('#view').textContent(),pinchBefore);
  assert.deepEqual(touchErrors,[]);
  // Touch axis controls, exact ranges, fitting and ruler seeking must not edit music.
  await touch.locator('[aria-controls=view-menu]').tap();await touch.locator('#fit').tap();
  const touchLayout=await touch.evaluate(()=>{
    const c=document.querySelector('#canvas').getBoundingClientRect(),p=document.querySelector('.pitch-axis-controls').getBoundingClientRect(),t=document.querySelector('.time-axis-controls').getBoundingClientRect();
    return {overflow:document.documentElement.scrollWidth>innerWidth,canvasHeight:c.height,axisLeft:p.right<=c.left+.5,timeAbove:t.bottom<=c.top+.5};
  });
  assert.ok(!touchLayout.overflow&&touchLayout.axisLeft&&touchLayout.timeAbove&&touchLayout.canvasHeight>=300);
  const axisBefore=await touch.locator('#view').textContent();await touch.locator('#time-in').tap();
  assert.notEqual(await touch.locator('#view').textContent(),axisBefore);
  const pitchBefore=await touch.locator('#view').textContent();await touch.locator('#axis-plus').tap();
  assert.notEqual(await touch.locator('#view').textContent(),pitchBefore);
  await touch.locator('[aria-controls=view-menu]').tap();await touch.locator('#fit').tap();
  for(const [id,value] of [['view-start',0],['view-end',8],['view-low',110],['view-high',880]])await touch.locator('#'+id).fill(String(value));
  await touch.locator('#apply-view').tap();
  assert.match(await touch.locator('#view').textContent(),/0–8 s/);
  assert.ok(await touch.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await touch.locator('#canvas').press('h');
  const rulerBox=await freshBox(),rp=f=>({x:rulerBox.x+(rulerBox.plotLeft+rulerBox.plotWidth*f)*rulerBox.width/1000,y:rulerBox.y+12*rulerBox.height/440});
  await stroke([rp(.1),rp(.2),rp(.25)]);
  close(Number.parseFloat(await touch.locator('#position').textContent()),2,.05);
  await touch.locator('#stop').tap();
  const navDownload=touch.waitForEvent('download');await touch.locator('#save').tap();
  const navFile=view(JSON.parse(await readFile(await (await navDownload).path(),'utf8')));
  assert.deepEqual(navFile,touchFile);
  assert.deepEqual(touchErrors,[]);
  console.log('PASS touch axis controls, exact range, timeline scrub and unchanged project: '+JSON.stringify(touchLayout));
  await touch.locator('#time-in').tap();
  const touchStart=Number(await touch.locator('#view-start').inputValue());
  const touchSpan=Number(await touch.locator('#view-end').inputValue())-touchStart;
  const timeNav=touch.locator('#time-navigator'),body=timeNav.locator('.navigator-body');
  await timeNav.scrollIntoViewIfNeeded();
  const nbox=await body.boundingBox(),ntrack=await timeNav.boundingBox();
  await stroke([{x:nbox.x+nbox.width/2,y:nbox.y+nbox.height/2},{x:nbox.x+nbox.width/2+ntrack.width*.1,y:nbox.y+nbox.height/2}]);
  assert.ok(Number(await touch.locator('#view-start').inputValue())>touchStart);
  close(Number(await touch.locator('#view-end').inputValue())-Number(await touch.locator('#view-start').inputValue()),touchSpan,1e-7);
  assert.ok(await touch.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  console.log('PASS touch viewport navigator drag and no horizontal overflow.');
  console.log('PASS touch pan and pinch navigation.');
  // Independent browser context: optional rhythm controls and exact save/load.
  {
  const rhythmPage=await browser.newPage({viewport:{width:1100,height:850},acceptDownloads:true});
  rhythmPage.on('dialog',d=>d.accept());await rhythmPage.goto(url);
  await rhythmPage.locator('#status').filter({hasText:'Ready.'}).waitFor();
  await rhythmPage.locator('#file').setInputFiles({name:'rhythm.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(wire({events:[{id:'r',start:.125,duration:.5,amplitude:.14,pitchCurve:[{offsetSeconds:0,pitch:9000},{offsetSeconds:.5,pitch:9100}]}]})))});
  await rhythmPage.locator('#status').filter({hasText:'Project loaded.'}).waitFor();
  await openRhythmRail(rhythmPage);
  await rhythmPage.locator('#rhythm-tempo-apply').click();
  // B.07.7: "Main grid by counts" was retired; the quick metre builds the identical 4/4 ÷2 grid.
  await rhythmPage.locator('#rhythm-metre').selectOption('4/4');await rhythmPage.locator('#rhythm-subdivision').selectOption('2');
  await rhythmPage.locator('#rhythm-show').check();
  assert.ok(await rhythmPage.locator('.rhythm-guide').count()>0);
  await editCommand(rhythmPage,'select-all');
  await rhythmPage.locator('[data-rhythm-section=editing]').click();
  await rhythmPage.locator('#rhythm-beats').click();
  // Quantize follows the Snap time switch (owner decision after B.07.6).
  await rhythmPage.locator('#rhythm-snap').check();
  await rhythmPage.locator('#rhythm-quantize').click();
  const rd= rhythmPage.waitForEvent('download');await rhythmPage.locator('#save').click();
  const rf=view(JSON.parse(await readFile(await (await rd).path(),'utf8')));
  assert.equal(rf.format,PROJECT);assert.equal(rf.music.events[0].startBeat,'0/1');
  assert.equal(rf.music.events[0].durationBeats,'1/1');assert.equal(rf.music.events[0].pitchCurve.at(-1).offsetBeats,'1/1');
  await rhythmPage.locator('#undo').click();
  const ud=rhythmPage.waitForEvent('download');await rhythmPage.locator('#save').click();
  const uf=view(JSON.parse(await readFile(await (await ud).path(),'utf8')));assert.equal(uf.music.events[0].startBeat,'1/4');
  await rhythmPage.locator('#rhythm-bpm').fill('60');await rhythmPage.locator('#rhythm-tempo-apply').click();
  close(Number(await rhythmPage.locator('#event-start').inputValue()),.25,1e-8);
  close(Number(await rhythmPage.locator('#event-duration').inputValue()),1,1e-8);
  await rhythmPage.locator('#file').setInputFiles({name:'one-grid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(wire(rf)))});
  await rhythmPage.locator('#status').filter({hasText:'Project loaded.'}).waitFor();
  await rhythmPage.locator('#rhythm-snap').check();await rhythmPage.locator('[aria-controls=view-menu]').click();await rhythmPage.locator('#reset-camera').click();
  await rhythmPage.locator('#draw-tool').click();await rhythmPage.locator('[data-tool=note]').click();
  await rhythmPage.locator('#canvas').scrollIntoViewIfNeeded();
  const rb=await rhythmPage.locator('#canvas').boundingBox(),rp=await rhythmPage.locator('.xenroll-plot').evaluate(el=>({left:Number(el.getAttribute('x')),width:Number(el.getAttribute('width'))}));
  const vs=Number(await rhythmPage.locator('#view-start').inputValue()),ve=Number(await rhythmPage.locator('#view-end').inputValue());
  const px=t=>rb.x+(rp.left+(t-vs)/(ve-vs)*rp.width)*rb.width/1000,py=rb.y+(28+.65*390)*rb.height/440;
  await rhythmPage.mouse.move(px(.43),py);await rhythmPage.mouse.down();await rhythmPage.mouse.move(px(.8),py,{steps:6});await rhythmPage.mouse.up();
  const sd=rhythmPage.waitForEvent('download');await rhythmPage.locator('#save').click();
  const sf=view(JSON.parse(await readFile(await (await sd).path(),'utf8')));
  // Cell snapping (owner request after B.07.6): a drag from 0.43 s to 0.8 s fills the 0.25 s cells it covers, 0.25–1 s.
  assert.equal(sf.music.events.length,2);assert.equal(sf.music.events[1].anchor,'seconds');close(sf.music.events[1].event.start,.25,1e-8);close(sf.music.events[1].event.duration,.75,1e-8);
  assert.deepEqual(sf.music.events[0],rf.music.events[0]);
  await rhythmPage.locator('#rhythm-new-anchor').selectOption('beats');await rhythmPage.locator('#canvas').scrollIntoViewIfNeeded();
  const rb2=await rhythmPage.locator('#canvas').boundingBox(),rp2=await rhythmPage.locator('.xenroll-plot').evaluate(el=>({left:Number(el.getAttribute('x')),width:Number(el.getAttribute('width'))}));
  const px2=t=>rb2.x+(rp2.left+(t-vs)/(ve-vs)*rp2.width)*rb2.width/1000,py2=rb2.y+(28+.4*390)*rb2.height/440;
  await rhythmPage.mouse.move(px2(1.04),py2);await rhythmPage.mouse.down();await rhythmPage.mouse.move(px2(1.46),py2,{steps:6});await rhythmPage.mouse.up();
  const bd=rhythmPage.waitForEvent('download');await rhythmPage.locator('#save').click();
  const bf=view(JSON.parse(await readFile(await (await bd).path(),'utf8')));assert.equal(bf.music.events.length,3);assert.equal(bf.music.events[2].anchor,'beats');assert.equal(bf.music.events[2].startBeat,'2/1');assert.equal(bf.music.events[2].durationBeats,'1/1');
  // Visible note/curve strokes stop at their actual endpoints, including selected drafts.
  assert.equal(await rhythmPage.locator('[data-event-id]').first().evaluate(el=>getComputedStyle(el).strokeLinecap),'butt');
  // Draw from both sides of a guide. With cell snapping the onset is the
  // guide at or before the pointer, so an earlier snapped onset must not
  // prepend a hold, and the curve fills the cells it covers.
  await rhythmPage.locator('#rhythm-new-anchor').selectOption('seconds');
  await rhythmPage.locator('#draw-tool').click();await rhythmPage.locator('[data-tool=curve]').click();
  let expectedEventCount=3;
  for(const [rawStart,rawEnd,expectedStart] of [[2.08,2.53,2],[2.42,2.95,2.25]]){
    await rhythmPage.locator('#canvas').scrollIntoViewIfNeeded();
    const cb=await rhythmPage.locator('#canvas').boundingBox(),cp=await rhythmPage.locator('.xenroll-plot').evaluate(el=>({left:Number(el.getAttribute('x')),width:Number(el.getAttribute('width'))}));
    const cx=t=>cb.x+(cp.left+(t-vs)/(ve-vs)*cp.width)*cb.width/1000,cy=f=>cb.y+(28+f*390)*cb.height/440;
    await rhythmPage.mouse.move(cx(rawStart),cy(.7));await rhythmPage.mouse.down();
    assert.equal(await rhythmPage.locator('.xenroll-notes .draft').count(),1,'Snapping forward must not reject the initial gesture');
    await rhythmPage.mouse.move(cx(rawStart+.045),cy(.62));
    await rhythmPage.mouse.move(cx(rawEnd),cy(.3),{steps:8});await rhythmPage.mouse.up();
    const download=rhythmPage.waitForEvent('download');await rhythmPage.locator('#save').click();
    const saved=view(JSON.parse(await readFile(await (await download).path(),'utf8')));
    assert.equal(saved.music.events.length,++expectedEventCount,'Each gesture must create a new event');
    const curve=saved.music.events.at(-1).event;
    close(curve.start,expectedStart,1e-8);close(curve.duration,.75,1e-8);
    assert.equal(curve.pitchCurve[0].offsetSeconds,0);
    assert.ok(curve.pitchCurve[1].offsetSeconds<.08,'First drawn motion must be preserved near onset');
    assert.ok(curve.pitchCurve[1].pitch>curve.pitchCurve[0].pitch+100,'First segment must change pitch immediately');
    close(curve.pitchCurve.at(-1).offsetSeconds,curve.duration,1e-10);
  }
  // A tap just before a guide fills the cell it is in (owner request: a click right of a cell's middle must not choose the next cell).
  await rhythmPage.locator('#canvas').scrollIntoViewIfNeeded();
  const tapBox=await rhythmPage.locator('#canvas').boundingBox(),tapPlot=await rhythmPage.locator('.xenroll-plot').evaluate(el=>({left:Number(el.getAttribute('x')),width:Number(el.getAttribute('width'))}));
  await rhythmPage.mouse.click(tapBox.x+(tapPlot.left+(3.42-vs)/(ve-vs)*tapPlot.width)*tapBox.width/1000,tapBox.y+(28+.5*390)*tapBox.height/440);
  const tapDownload=rhythmPage.waitForEvent('download');await rhythmPage.locator('#save').click();
  const tapSaved=view(JSON.parse(await readFile(await (await tapDownload).path(),'utf8')));
  assert.equal(tapSaved.music.events.length,++expectedEventCount);
  const tapEvent=tapSaved.music.events.at(-1).event;
  close(tapEvent.start,3.25,1e-8);close(tapEvent.duration,.25,1e-8);assert.equal(tapEvent.pitchCurve.length,1);
  await rhythmPage.locator('#rhythm-click').check();await rhythmPage.locator('#play').click();
  await rhythmPage.locator('#stop').click();
  // Adding a second grid keeps the existing grid and events.
  await rhythmPage.locator('[data-rhythm-section=references]').click();await openLaneExact(rhythmPage);
  await rhythmPage.locator('#rhythm-grid-id').fill('triples');
  await rhythmPage.locator('#rhythm-period').fill('2');
  await rhythmPage.locator('#rhythm-weights').fill('1,1,1');
  await rhythmPage.locator('#rhythm-subweights').fill('');
  await rhythmPage.locator('#rhythm-grid-upsert').click();
  assert.ok((await rhythmPage.locator('#rhythm-state').textContent()).includes('2 independent grids'));
  await rhythmPage.locator('#rhythm-show').check();
  assert.ok(await rhythmPage.locator('.rhythm-guide[data-grid-ids~="triples"]').count()>0);
  // B.07.7: the lane's Show toggle hides every level of it as one saved edit.
  await rhythmPage.locator('[data-lane-toggle=show][data-grid=triples]').click();await openLaneLevels(rhythmPage,'triples');
  assert.equal(await rhythmPage.locator('.rhythm-guide[data-grid-ids~="triples"]').count(),0);
  assert.ok(await rhythmPage.locator('.rhythm-guide[data-grid-ids~="main"]').count()>0);
  // Visibility must not disable snap or click selection.
  assert.equal(await rhythmPage.locator('[data-grid-id="triples"][data-level-id="pulse"][data-rhythm-target="snap"]').isChecked(),true);
  assert.equal(await rhythmPage.locator('[data-grid-id="triples"][data-level-id="pulse"][data-rhythm-target="click"]').isChecked(),true);
  const multiDownload=rhythmPage.waitForEvent('download');await rhythmPage.locator('#save').click();
  const mf=view(JSON.parse(await readFile(await (await multiDownload).path(),'utf8')));
  assert.equal(mf.format,PROJECT);assert.deepEqual(mf.rhythm.grids.map(g=>g.id),['main','triples']);assert.deepEqual(mf.music,tapSaved.music);
  assert.deepEqual(mf.guides,{rhythm:{triples:{levels:{cycle:{show:false},pulse:{show:false}}}}},'lane choices are saved');
  await rhythmPage.locator('#undo').click();assert.ok(await rhythmPage.locator('.rhythm-guide[data-grid-ids~="triples"]').count()>0,'undo shows the lane again');
  await rhythmPage.locator('#undo').click();assert.ok((await rhythmPage.locator('#rhythm-state').textContent()).includes('· 1 grid'));
  await rhythmPage.locator('#redo').click();assert.ok((await rhythmPage.locator('#rhythm-state').textContent()).includes('2 independent grids'));
  await rhythmPage.locator('#file').setInputFiles({name:'two-grids.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(wire(mf)))});
  await rhythmPage.locator('#status').filter({hasText:'Project loaded.'}).waitFor();
  await rhythmPage.locator('[data-rhythm-section=metronome]').click();
  await rhythmPage.locator('#rhythm-click').check();await rhythmPage.locator('#rhythm-coincidence').selectOption('separate');
  await rhythmPage.locator('#play').click();await rhythmPage.locator('#stop').click();
  async function selectTripleSnap(){
    await rhythmPage.locator('[data-rhythm-section=references]').click();
    await rhythmPage.locator('#rhythm-snap').check();await openLaneLevels(rhythmPage);
    for(const el of await rhythmPage.locator('[data-rhythm-target="snap"]').all())await el.uncheck();
    await rhythmPage.locator('[data-grid-id="triples"][data-level-id="pulse"][data-rhythm-target="snap"]').check();
  }
  async function saveRhythm(){
    const dl=rhythmPage.waitForEvent('download');await rhythmPage.locator('#save').click();
    return view(JSON.parse(await readFile(await (await dl).path(),'utf8')));
  }
  async function coordinates(){
    await rhythmPage.locator('#canvas').scrollIntoViewIfNeeded();
    const box=await rhythmPage.locator('#canvas').boundingBox(),plot=await rhythmPage.locator('.xenroll-plot').evaluate(el=>({left:Number(el.getAttribute('x')),width:Number(el.getAttribute('width'))}));
    const a=Number(await rhythmPage.locator('#view-start').inputValue()),b=Number(await rhythmPage.locator('#view-end').inputValue());
    return {x:t=>box.x+(plot.left+(t-a)/(b-a)*plot.width)*box.width/1000,y:f=>box.y+(28+f*390)*box.height/440,dx:t=>t/(b-a)*plot.width*box.width/1000};
  }
  await selectTripleSnap();
  await rhythmPage.locator('[data-rhythm-section=editing]').click();
  await rhythmPage.locator('#rhythm-new-anchor').selectOption('beats');
  await rhythmPage.locator('[aria-controls=view-menu]').click();await rhythmPage.locator('#reset-camera').click();await rhythmPage.locator('#draw-tool').click();await rhythmPage.locator('[data-tool=note]').click();
  let xy=await coordinates();
  await rhythmPage.mouse.move(xy.x(4.08),xy.y(.47));await rhythmPage.mouse.down();await rhythmPage.mouse.move(xy.x(4.62),xy.y(.47),{steps:6});
  assert.equal(await rhythmPage.locator('.xenroll-notes .draft').count(),1);
  await rhythmPage.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
  const draftPath=await rhythmPage.locator('.xenroll-notes .draft').getAttribute('d');
  await rhythmPage.mouse.up();
  const drawn=await saveRhythm(),fresh=drawn.music.events.at(-1);
  assert.equal(drawn.music.events.length,mf.music.events.length+1);
  assert.equal(fresh.anchor,'beats');assert.equal(fresh.startBeat,'8/1');assert.equal(fresh.durationBeats,'4/3');
  const eventPath=()=>rhythmPage.locator('[data-event-id="'+fresh.id+'"]');
  assert.equal(await eventPath().getAttribute('d'),draftPath);
  await rhythmPage.locator('#draw-tool').click();await rhythmPage.locator('[data-tool=select]').click();xy=await coordinates();
  const grip=await rhythmPage.locator('[data-resize-id="'+fresh.id+'"]').boundingBox();
  assert.ok(grip,'new beat note must remain selected for resize');
  const beforeResize=await eventPath().getAttribute('d');
  await rhythmPage.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);await rhythmPage.mouse.down();
  await rhythmPage.mouse.move(grip.x+grip.width/2+xy.dx(5.03-4-2/3),grip.y+grip.height/2,{steps:6});
  await rhythmPage.waitForFunction(({id,old})=>document.querySelector('[data-event-id="'+id+'"]').getAttribute('d')!==old,{id:fresh.id,old:beforeResize});
  await rhythmPage.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
  const resizePreview=await eventPath().getAttribute('d');await rhythmPage.mouse.up();
  assert.equal(await eventPath().getAttribute('d'),resizePreview);
  const resized=await saveRhythm();assert.equal(resized.music.events.at(-1).durationBeats,'2/1');
  // A native beat-domain group move across a nonlinear tempo map. The second
  // event has a real pitch trajectory. Compare the rendered preview to commit.
  const fixture={...mf,music:{...mf.music,tempoMap:{format:'xen-tempo-map-v1',startSeconds:'0/1',points:[{beat:'0/1',bpm:'60/1',interpolation:'linear-bpm'},{beat:'4/1',bpm:'240/1',interpolation:'step'}]},events:[
    {anchor:'beats',id:'move-a',startBeat:'1/2',durationBeats:'2/3',amplitude:.1,pitchCurve:[{offsetBeats:'0/1',pitch:9000}]},
    {anchor:'beats',id:'move-b',startBeat:'5/6',durationBeats:'2/3',amplitude:.1,pitchCurve:[{offsetBeats:'0/1',pitch:9400},{offsetBeats:'2/3',pitch:9600}]}
  ]}};
  await rhythmPage.locator('#file').setInputFiles({name:'nonlinear.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(wire(fixture)))});
  await rhythmPage.locator('#status').filter({hasText:'Project loaded.'}).waitFor();
  await selectTripleSnap();await rhythmPage.locator('#draw-tool').click();await rhythmPage.locator('[data-tool=select]').click();await editCommand(rhythmPage,'select-all');
  await rhythmPage.locator('[aria-controls=view-menu]').click();await rhythmPage.locator('#reset-camera').click();xy=await coordinates();
  const firstPath=rhythmPage.locator('[data-event-id="move-a"]'),secondPath=rhythmPage.locator('[data-event-id="move-b"]');
  const fbox=await firstPath.boundingBox(),oldSecond=await secondPath.getAttribute('d');
  const t=beat=>4/3*Math.log1p(3*beat/4),dx=xy.dx(t(4/3)-t(.5));
  await rhythmPage.mouse.move(fbox.x+fbox.width/2,fbox.y+fbox.height/2);await rhythmPage.mouse.down();
  await rhythmPage.mouse.move(fbox.x+fbox.width/2+dx,fbox.y+fbox.height/2,{steps:8});
  await rhythmPage.waitForFunction(old=>document.querySelector('[data-event-id="move-b"]').getAttribute('d')!==old,oldSecond);
  await rhythmPage.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
  const movePreview=await secondPath.getAttribute('d');await rhythmPage.mouse.up();
  assert.equal(await secondPath.getAttribute('d'),movePreview,'native nonlinear move must commit the displayed preview');
  const moved=await saveRhythm();assert.equal(moved.music.events[0].startBeat,'4/3');assert.equal(moved.music.events[1].startBeat,'5/3');
  assert.deepEqual(moved.music.events[1].pitchCurve,fixture.music.events[1].pitchCurve);
  // Save flushes the recovery record. Reload and explicitly restore it.
  await rhythmPage.locator('#recovery-status[data-state=saved]').waitFor();
  await rhythmPage.reload();await rhythmPage.locator('#status').filter({hasText:'Ready.'}).waitFor();
  await openCommands(rhythmPage);await rhythmPage.locator('#recovery-menu summary').click();await rhythmPage.locator('#restore-recovery').click();
  await rhythmPage.locator('#status').filter({hasText:'Working copy restored.'}).waitFor();
  assert.deepEqual(await saveRhythm(),moved);
  await rhythmPage.close();
  console.log('PASS rhythm controls, exact quantization, undo, export/reload and metronome transport.');
  }
  // B.02.6e user acceptance: exercise the actual form and native browser
  // transport, supplementing the earlier grid and nonlinear gesture cases.
  {
    const p=await browser.newPage({viewport:{width:1100,height:850},acceptDownloads:true});
    p.on('dialog',d=>d.accept());
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>{
      const Native=window.AudioContext;
      window.__rhythmStarts=[];
      class ObservedContext extends Native{
        createOscillator(){
          const o=super.createOscillator(),start=o.start.bind(o),set=o.frequency.setValueAtTime.bind(o.frequency);
          let hz=null;
          o.frequency.setValueAtTime=(value,time)=>{if(hz===null)hz=value;return set(value,time);};
          o.start=(...args)=>{window.__rhythmStarts.push({hz:hz??o.frequency.value,at:args[0],now:this.currentTime});return start(...args);};
          return o;
        }
      }
      window.AudioContext=ObservedContext;
    });
    await p.goto(url);await p.locator('#status').filter({hasText:'Ready.'}).waitFor();
    await loadEmpty(p);
    await openRhythmRail(p);
    const q=id=>p.locator('#'+id);
    async function save(){
      const dl=p.waitForEvent('download');await q('save').click();
      return view(JSON.parse(await readFile(await (await dl).path(),'utf8')));
    }
    async function load(data){
      await q('file').setInputFiles({name:'acceptance.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(wire(data)))});
      await q('status').filter({hasText:'Project loaded.'}).waitFor();
    }
    const section=name=>p.locator('[data-rhythm-section='+name+']').click();
    async function grid(id,period,origin,weights,groups,sub){
      await section('references');await openLaneExact(p);
      for(const [key,value] of Object.entries({'grid-id':id,period,origin,weights,groups,subweights:sub}))await q('rhythm-'+key).fill(value);
      await q('rhythm-grid-upsert').click();
      assert.equal(await q('status').getAttribute('data-error'),'false');
    }
    const target=(id,level,kind)=>p.locator('[data-grid-id="'+id+'"][data-level-id="'+level+'"][data-rhythm-target="'+kind+'"]');
    async function only(kind,choices){
      await section('references');await openLaneLevels(p);
      for(const el of await p.locator('[data-rhythm-target="'+kind+'"]').all())await el.uncheck();
      for(const [id,level] of choices)await target(id,level,kind).check();
    }
    async function xy(){
      await q('canvas').scrollIntoViewIfNeeded();
      const r=await q('canvas').boundingBox(),plot=await p.locator('.xenroll-plot').evaluate(e=>({left:Number(e.getAttribute('x')),width:Number(e.getAttribute('width'))}));
      const start=Number(await q('view-start').inputValue()),end=Number(await q('view-end').inputValue());
      return {x:t=>r.x+(plot.left+(t-start)/(end-start)*plot.width)*r.width/1000,y:f=>r.y+(28+390*f)*r.height/440,dx:t=>t/(end-start)*plot.width*r.width/1000};
    }
    const frame=()=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
    const log=(n,label)=>console.log('ACCEPTANCE B02.6e '+n+' PASS '+label);
    await q('rhythm-tempo-apply').click();
    await grid('duples','4','0','1,1,1,1','','1,1');
    await grid('triples','4','0','1,1,1','','');
    await grid('additive','7/2','0','1,1,1,1,1,1,1','2,2,3','2,1');
    await q('rhythm-show').check();
    let config=await save();
    assert.equal(config.format,PROJECT);
    assert.deepEqual(config.rhythm.grids.map(e=>e.id),['duples','triples','additive']);
    assert.deepEqual(config.rhythm.grids.map(e=>e.grid.period),['4/1','4/1','7/2']);log(2,'three independent grids');
    const additive=config.rhythm.grids[2].grid;
    assert.deepEqual(additive.levels.find(e=>e.id==='group').steps,['1/1','1/1','3/2']);log(5,'additive 2+2+3 groups');
    assert.deepEqual(additive.levels.find(e=>e.id==='subdivision').steps,Array.from({length:7},()=>['1/3','1/6']).flat());log(6,'unequal 2:1 subdivisions');
    await q('rhythm-level-add').click();
    config=await save();
    const nested=config.rhythm.grids[2].grid.levels.find(e=>e.id==='nested');
    assert.equal(nested.parentId,'subdivision');assert.deepEqual(nested.steps,Array.from({length:7},()=>['1/9','1/9','1/9','1/18','1/18','1/18']).flat());log(7,'nested exact refinement');
    // Change only visibility, keeping hidden pulse targets eligible.
    await openLaneLevels(p,'triples');for(const el of await p.locator('[data-grid-id="triples"][data-rhythm-target="show"]').all())await el.uncheck();
    assert.equal(await p.locator('.rhythm-guide[data-grid-ids~="triples"]').count(),0);
    assert.ok(await p.locator('.rhythm-guide[data-grid-ids~="duples"]').count()>0);
    assert.equal(await target('triples','pulse','snap').isChecked(),true);assert.equal(await target('triples','pulse','click').isChecked(),true);log(3,'independent visibility');
    await section('editing');
    await q('rhythm-snap').uncheck();await q('rhythm-new-anchor').selectOption('seconds');await q('view-menu-tab').click();await q('reset-camera').click();
    await p.locator('#draw-tool').click();await p.locator('[data-tool=note]').click();
    let pos=await xy();
    for(const [a,b,y] of [[.17,.49,.55],[.91,1.27,.4]]){
      await p.mouse.move(pos.x(a),pos.y(y));await p.mouse.down();await p.mouse.move(pos.x(b),pos.y(y),{steps:6});await p.mouse.up();
    }
    await p.locator('#draw-tool').click();await p.locator('[data-tool=curve]').click();pos=await xy();
    await p.mouse.move(pos.x(1.43),pos.y(.65));await p.mouse.down();await p.mouse.move(pos.x(1.79),pos.y(.3),{steps:8});await p.mouse.up();
    const free=await save();assert.equal(free.music.events.length,3);
    assert.ok(free.music.events.every(e=>e.anchor==='seconds'));
    assert.ok(Math.abs(free.music.events[0].event.start-.17)<.03);
    assert.ok(free.music.events[2].event.pitchCurve.length>2);log(1,'freeform notes and curves');
    await only('snap',[['triples','pulse']]);await q('rhythm-snap').check();
    await section('editing');
    await p.locator('#draw-tool').click();await p.locator('[data-tool=select]').click();await editCommand(p,'select-all');await q('rhythm-quantize').click();
    const quantized=await save(),delta=free.music.events[0].event.start;
    assert.equal(quantized.music.events[0].event.start,0);
    for(let i=0;i<free.music.events.length;i++){
      const a=free.music.events[i].event,b=quantized.music.events[i].event;
      close(b.start,a.start-delta,1e-10);assert.equal(b.duration,a.duration);assert.deepEqual(b.pitchCurve,a.pitchCurve);
    }
    log(11,'native group quantization preserves spacing and curves');
    await q('rhythm-new-anchor').selectOption('beats');await p.locator('#draw-tool').click();await p.locator('[data-tool=curve]').click();pos=await xy();
    await p.mouse.move(pos.x(2.08),pos.y(.7));await p.mouse.down();
    await p.mouse.move(pos.x(2.13),pos.y(.62));await p.mouse.move(pos.x(2.62),pos.y(.3),{steps:8});await frame();
    const preview=await p.locator('.xenroll-notes .draft').getAttribute('d');
    await p.mouse.up();
    const drawn=await save(),curve=drawn.music.events.at(-1);
    assert.equal(curve.anchor,'beats');assert.equal(curve.startBeat,'4/1');assert.equal(curve.durationBeats,'4/3');
    assert.equal(curve.pitchCurve[0].offsetBeats,'0/1');assert.equal(curve.pitchCurve.at(-1).offsetBeats,'4/3');
    assert.ok(curve.pitchCurve[1].pitch>curve.pitchCurve[0].pitch+100);
    assert.equal(await p.locator('[data-event-id="'+curve.id+'"]').getAttribute('d'),preview);
    assert.equal(await p.locator('.rhythm-guide[data-grid-ids~="triples"]').count(),0);
    log(4,'snap to hidden qualified pulse only');log(8,'beat-anchored curve and exact preview');
    await p.locator('#draw-tool').click();await p.locator('[data-tool=select]').click();pos=await xy();
    const grip=await p.locator('[data-left-resize-id="'+curve.id+'"]').boundingBox();
    assert.ok(grip,'left handle for new curve');
    await p.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);await p.mouse.down();
    await p.mouse.move(grip.x+grip.width/2+pos.dx(1.35-2),grip.y+grip.height/2,{steps:8});await frame();
    const leftPreview=await p.locator('[data-event-id="'+curve.id+'"]').getAttribute('d');await p.mouse.up();
    const resized=await save(),left=resized.music.events.at(-1);
    assert.equal(left.startBeat,'8/3');assert.equal(left.durationBeats,'8/3');assert.equal(left.pitchCurve.at(-1).offsetBeats,'8/3');
    assert.deepEqual(left.pitchCurve.map(k=>k.pitch),curve.pitchCurve.map(k=>k.pitch));
    assert.equal(await p.locator('[data-event-id="'+curve.id+'"]').getAttribute('d'),leftPreview);log(10,'exact left resize; right resize covered by preceding case');
    // Structural replacement and removal must never alter musical data.
    await grid('additive','7/2','1/7','1,1,1,1,1,1,1','2,2,3','2,1');
    const replaced=await save();assert.equal(replaced.rhythm.grids[2].grid.origin,'1/7');assert.deepEqual(replaced.music,resized.music);
    await q('undo').click();assert.deepEqual(await save(),resized);
    await q('redo').click();assert.deepEqual(await save(),replaced);
    await p.locator('[data-grid-action=remove][data-grid=additive]').click();await q('rhythm-confirm-apply').click();const removed=await save();assert.equal(removed.rhythm.grids.length,2);assert.deepEqual(removed.music,resized.music);
    await q('undo').click();assert.deepEqual(await save(),replaced);
    await q('redo').click();assert.deepEqual(await save(),removed);
    log(16,'replace/remove/undo/redo are atomic and preserve music');
    await load(removed);assert.deepEqual(await save(),removed);log(17,'load and re-export');
    // Observe real oscillator starts made by the normal workstation transport.
    // The existing offline PCM fixture separately verifies their actual waveforms.
    // B.07.7d: lane choices travel in the file; this fixture starts from the defaults.
    const {guides:_removedGuides,...removedDefaults}=removed;
    const audioFixture={...removedDefaults,music:{...removed.music,events:[{anchor:'seconds',event:{id:'held',start:0,duration:4,amplitude:.14,pitchCurve:[{offsetSeconds:0,pitch:9000}]}}]}};
    await load(audioFixture);await only('click',[['duples','pulse'],['triples','pulse']]);await q('rhythm-click').check();
    async function begin(policy){
      await section('metronome');
      await q('stop').click();await q('rhythm-coincidence').selectOption(policy);
      await p.evaluate(()=>{window.__rhythmStarts.length=0;});
      await q('play').click();await q('playback-status').filter({hasText:'Playing.'}).waitFor();
      await p.waitForFunction(()=>window.__rhythmStarts.some(v=>v.hz===660));
      return p.evaluate(()=>window.__rhythmStarts.filter(v=>[660,770].includes(v.hz)));
    }
    let trace=await begin('separate');
    assert.ok(trace.some(v=>v.hz===770),'second independent voice scheduled');
    const aa=trace.find(v=>v.hz===660),bb=trace.find(v=>v.hz===770);close(aa.at,bb.at,1e-9);
    await q('pause').click();await q('playback-status').filter({hasText:'Paused.'}).waitFor();
    await seekTo(p,.5);await q('playback-status').filter({hasText:'Position set.'}).waitFor();
    close(Number.parseFloat(await q('position').textContent()),.5,.02);
    await q('play').click();await q('playback-status').filter({hasText:'Playing.'}).waitFor();
    await p.waitForFunction(()=>Number.parseFloat(document.querySelector('#position').textContent)>.5);
    await q('stop').click();assert.equal(await q('position').textContent(),'0.00 s');
    log(15,'concurrent transport play pause seek stop');
    trace=await begin('merge');assert.ok(trace.some(v=>v.hz===660));assert.ok(!trace.some(v=>v.hz===770),'coincident losing stream not allocated');
    await q('stop').click();log(13,'separate coincident starts vs merged winner; native PCM gate measures timbres');
    await section('references');
    await target('triples','pulse','click').uncheck();
    assert.equal(await target('triples','pulse','show').isChecked(),true);
    trace=await begin('separate');assert.ok(!trace.some(v=>v.hz===770));
    await q('stop').click();log(12,'click selection independent of visibility; muted stream not allocated');
    const {guides:audioGuides,...audioSaved}=await save();assert.deepEqual(audioSaved,audioFixture);
    assert.deepEqual(audioGuides,{rhythm:{duples:{levels:{cycle:{click:false}}},triples:{levels:{cycle:{click:false},pulse:{click:false}}}}},'only the click choices changed, and they are saved');
    // B.02.7: edit the canonical map through the form; mixed anchors,
    // full trajectories, invalid transaction, history, reload and recovery.
    const mixed={...audioFixture,music:{...audioFixture.music,events:[...audioFixture.music.events,
      {anchor:'beats',id:'warp',startBeat:'1/1',durationBeats:'2/1',amplitude:.1,pitchCurve:[{offsetBeats:'0/1',pitch:9400},{offsetBeats:'1/1',pitch:9800},{offsetBeats:'2/1',pitch:9600}]}]}};
    await load(mixed);await q('view-menu-tab').click();await q('reset-camera').click();
    const fixed=p.locator('[data-event-id="held"]'),warp=p.locator('[data-event-id="warp"]');
    const oldFixed=await fixed.getAttribute('d'),oldWarp=await warp.getAttribute('d');
    await section('tempo');
    await q('rhythm-tempo-origin').fill('0');
    const rows='0 60 linear-period\n2 120 linear-bpm\n4 60 step';
    await q('rhythm-tempo-points').fill(rows);await q('rhythm-map-apply').click();
    const mapped=await save();
    assert.deepEqual(mapped.music.events,mixed.music.events);
    assert.deepEqual(mapped.music.tempoMap.points.map(v=>v.interpolation),['linear-period','linear-bpm','step']);
    assert.equal(await fixed.getAttribute('d'),oldFixed);assert.notEqual(await warp.getAttribute('d'),oldWarp);
    const probe=await warp.evaluate(el=>{const pt=el.getPointAtLength(el.getTotalLength()/2),v=pt.matrixTransform(el.getScreenCTM());return {x:v.x,y:v.y};});
    await p.locator('#draw-tool').click();await p.locator('[data-tool=select]').click();await p.mouse.click(probe.x,probe.y);
    close(Number(await q('event-start').inputValue()),.875,1e-5);
    close(Number(await q('event-duration').inputValue()),1.5+2*Math.log(4/3)-.875,1e-5);
    await q('rhythm-tempo-points').fill('0 60 step\n0 120 step');await q('rhythm-map-apply').click();
    assert.equal(await q('status').getAttribute('data-error'),'true');assert.deepEqual(await save(),mapped);
    await q('rhythm-map-reset').click();assert.equal(await q('rhythm-tempo-points').inputValue(),'0/1 60/1 linear-period\n2/1 120/1 linear-bpm\n4/1 60/1 step');
    await q('undo').click();assert.deepEqual(await save(),mixed);
    await q('redo').click();assert.deepEqual(await save(),mapped);
    await load(mapped);assert.deepEqual(await save(),mapped);
    assert.equal(await q('rhythm-tempo-points').inputValue(),'0/1 60/1 linear-period\n2/1 120/1 linear-bpm\n4/1 60/1 step');
    console.log('ACCEPTANCE B02.7 PASS mixed anchors, full curves, variable tempo editor, invalid transaction, history and reload');
    // Click-only with empty and nonempty music. Native oscillator instrumentation
    // is observational; all scheduling still uses the real AudioContext.
    // B.07.7d: only() saves lane Click choices in the file, so these checks compare everything but them.
    const unchosen=d=>{const {guides:_g,...rest}=d;return rest;};
    const empty={...mapped,music:{...mapped.music,events:[]}};
    await load(empty);await only('click',[['duples','pulse'],['triples','pulse']]);await q('rhythm-click').check();
    await section('metronome');
    await q('rhythm-click-only').check();await q('rhythm-click-end').fill('1.2');await q('rhythm-click-end').press('Tab');
    await q('rhythm-coincidence').selectOption('separate');
    await p.evaluate(()=>{window.__rhythmStarts.length=0;});
    await q('play').click();await q('playback-status').filter({hasText:'Playing.'}).waitFor();
    await p.waitForFunction(()=>window.__rhythmStarts.some(v=>v.hz===660)&&window.__rhythmStarts.some(v=>v.hz===770));
    await q('playback-status').filter({hasText:'Playback finished.'}).waitFor({timeout:10000});
    close(Number.parseFloat(await q('position').textContent()),1.2,.02);
    const solo=await p.evaluate(()=>window.__rhythmStarts.slice());
    assert.ok(solo.every(v=>[660,770].includes(v.hz)));assert.equal(solo.filter(v=>v.hz===660).length,2);assert.equal(solo.filter(v=>v.hz===770).length,2);
    assert.deepEqual(unchosen(await save()),unchosen(empty));
    await load(mapped);await only('click',[['duples','pulse'],['triples','pulse']]);await q('rhythm-click').check();
    await section('metronome');
    await q('rhythm-click-only').check();await q('rhythm-click-end').fill('3');await q('rhythm-click-end').press('Tab');
    await q('rhythm-coincidence').selectOption('separate');
    await p.evaluate(()=>{window.__rhythmStarts.length=0;});
    await q('play').click();await q('playback-status').filter({hasText:'Playing.'}).waitFor();
    await p.waitForFunction(()=>window.__rhythmStarts.some(v=>v.hz===660));
    await q('pause').click();await q('playback-status').filter({hasText:'Paused.'}).waitFor();
    await seekTo(p,.5);await q('playback-status').filter({hasText:'Position set.'}).waitFor();
    await q('play').click();await q('playback-status').filter({hasText:'Playing.'}).waitFor();await q('stop').click();
    assert.equal(await q('position').textContent(),'0.00 s');
    assert.ok((await p.evaluate(()=>window.__rhythmStarts.slice())).every(v=>[660,770].includes(v.hz)));
    assert.deepEqual(unchosen(await save()),unchosen(mapped));
    await q('rhythm-click-only').uncheck();await p.evaluate(()=>{window.__rhythmStarts.length=0;});
    await q('play').click();await q('playback-status').filter({hasText:'Playing.'}).waitFor();
    await p.waitForFunction(()=>window.__rhythmStarts.some(v=>![660,770].includes(v.hz)));await q('stop').click();
    assert.deepEqual(unchosen(await save()),unchosen(mapped));
    console.log('ACCEPTANCE B02.7 PASS empty/nonempty click-only playback, finite finish, pause/seek/stop, normal playback restoration and no phantom events');
    // Representative phase-shifted additive/swing structure against an
    // accelerating polymetric/polyrhythmic reference collection.
    await grid('additive','7/2','1/7','1,1,1,1,1,1,1','2,2,3','2,1');
    await q('rhythm-show').check();
    assert.ok(await p.locator('.rhythm-guide[data-grid-ids~="additive"]').count()>0);
    const composed=await save();assert.deepEqual(composed.music,mapped.music);
    assert.equal(composed.rhythm.grids.at(-1).grid.origin,'1/7');
    await only('click',[['duples','pulse'],['triples','pulse'],['additive','pulse']]);
    await section('metronome');
    await q('rhythm-click').check();await q('rhythm-coincidence').selectOption('separate');
    await p.evaluate(()=>{window.__rhythmStarts.length=0;});
    await q('play').click();await q('playback-status').filter({hasText:'Playing.'}).waitFor();
    await p.waitForFunction(()=>window.__rhythmStarts.some(v=>v.hz===880));await q('stop').click();
    const chosen=await save();assert.deepEqual(unchosen(chosen),unchosen(composed));assert.ok(chosen.guides.rhythm.additive,'click choices saved');
    await p.locator('#recovery-status[data-state=saved]').waitFor();
    await p.reload();await q('status').filter({hasText:'Ready.'}).waitFor();
    await openCommands(p);await q('recovery-menu').locator('summary').click();await q('restore-recovery').click();
    await q('status').filter({hasText:'Working copy restored.'}).waitFor();
    assert.deepEqual(await save(),chosen,'recovery keeps the lane choices too');
    console.log('ACCEPTANCE B02.7 PASS accelerating phase-shifted additive/swing and concurrent grids with mixed-anchor music and recovery');
    assert.deepEqual(errors,[]);
    await p.close();
    console.log('ACCEPTANCE B02.6e 9,14,18 PASS preceding nonlinear preview and recovery browser assertions');
  }
  console.log('PASS: browser drawing, polyphony, curve audition, move, resize, delete, pan/zoom, save/load, invalid import, playback, seek, pause/stop, touch drawing/selection and cancellation.');
  }
  if(failed.length){console.error('\nFAILED: '+failed.join(', '));process.exitCode=1;}
}finally{
  if(browser)await browser.close();
  if(server.exitCode===null&&server.signalCode===null){const exited=once(server,'exit');server.kill();await exited;}
}
