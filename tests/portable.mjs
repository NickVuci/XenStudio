import assert from 'node:assert/strict';
import {engines as selectEngines} from './engines.mjs';
import {verifyEvaluation} from './evaluation-browser.mjs';
import {verifySoundUI} from './sound-browser.mjs';
import {verifyInstrumentPanel,verifyStudioProjects} from './instrument-browser.mjs';
import {readFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {reveal,editCommand,followMenus,openCommands} from './reveal-helper.mjs';
const playwright=process.env.PLAYWRIGHT_MODULE?await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href):await import('playwright');
const url=new URL('../dist/xenstudio/index.html',import.meta.url).href;
const engines=selectEngines();
let failed=0;
for(const name of engines){
  let browser,page;
  try{
    browser=await playwright[name].launch({headless:true});await followMenus(browser);
    await verifySoundUI(browser,url);
    await verifyInstrumentPanel(browser,url);
    await verifyStudioProjects(browser,url);
    await verifyEvaluation(browser,url,{portable:true});
    page=await browser.newPage({viewport:{width:1100,height:850},acceptDownloads:true});
    // Block external HTTP requests rather than offline-emulating file navigation
    // (WebKit's offline emulation can itself reject local file loads).
    await page.route(/^https?:/i,route=>route.abort());
    const errors=[],network=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log(name+' console: '+m.text());});
    page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
    // Observe actual native contexts without changing their methods or clock values.
    await page.addInitScript(()=>{
      window.__xenAudioContexts=[];
      const Native=window.AudioContext||window.webkitAudioContext;
      if(Native){
        const observed=new Proxy(Native,{construct(target,args,newTarget){
          const ctx=Reflect.construct(target,args,newTarget);
          window.__xenAudioContexts.push(ctx);return ctx;
        }});
        if(window.AudioContext)window.AudioContext=observed;
        else window.webkitAudioContext=observed;
      }
    });
    await page.goto(url);
    await page.locator('#status').filter({hasText:'Ready.'}).waitFor({timeout:10000});
    // The canvas has rendered its axes; background grid lines are off by default (Guides panel).
    assert.ok(await page.locator('.xenroll-grid [data-axis-tick="time"]').count()>0);assert.equal(await page.locator('.xenroll-grid .grid-line').count(),0);
    const box=await page.locator('#canvas').boundingBox(),plot=await page.locator('.xenroll-plot').evaluate(el=>({left:Number(el.getAttribute('x')),width:Number(el.getAttribute('width'))}));
    const point=(t,p)=>({x:box.x+(plot.left+t*plot.width)*box.width/1000,y:box.y+(28+p*390)*box.height/440});
    const a=point(.1,.5),b=point(.4,.5);
    await page.mouse.move(a.x,a.y);await page.locator('.xenroll-tip').waitFor();
    assert.match(await page.locator('.xenroll-tip .tip-pitch').textContent(),/Hz$/);assert.match(await page.locator('.xenroll-tip .tip-time').textContent(),/s$/);
    await page.mouse.down();
    await page.mouse.move(b.x,b.y,{steps:10});await page.mouse.up();
    assert.equal(await page.locator('.xenroll-notes .event:not(.draft)').count(),1);
    for(const [id,value] of [['view-start',0],['view-end',8],['view-low',110],['view-high',880]])await page.locator('#'+id).fill(String(value));
    await page.locator('#apply-view').click();assert.match(await page.locator('#view').textContent(),/0–8 s/);
    await page.locator('#play').hover();await page.locator('#control-tooltip').filter({hasText:'Space'}).waitFor();
    await page.locator('#play').click();
    const sample=()=>page.evaluate(()=>window.__xenAudioContexts.map(ctx=>{
      let timestamp;try{timestamp=ctx.getOutputTimestamp?.()}catch(e){timestamp={error:String(e)}}
      return {state:ctx.state,processing:ctx.currentTime,performanceMs:performance.now(),timestamp,
        baseLatency:ctx.baseLatency,outputLatency:ctx.outputLatency,
        position:document.querySelector('#position').textContent};
    }));
    console.log('Portable clock initial '+name+' '+JSON.stringify(await sample()));
    await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor({timeout:10000});
    await page.waitForFunction(()=>Number.parseFloat(document.querySelector('#position').textContent)>.05,{},{timeout:10000});
    const clock=await sample();
    console.log('Portable clock advancing '+name+' '+JSON.stringify(clock));
    assert.ok(clock.some(c=>c.state==='running'&&c.processing>0),'native processing clock must advance');
    await page.locator('#pause').click();
    await page.locator('#playback-status').filter({hasText:'Paused.'}).waitFor();
    const paused=await page.locator('#position').textContent();
    await page.waitForTimeout(100);assert.equal(await page.locator('#position').textContent(),paused);
    await page.locator('#play').click();await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
    await page.locator('#stop').click();
    assert.equal(await page.locator('#position').textContent(),'0.00 s');
    const download=page.waitForEvent('download');await page.locator('#save').click();
    const d=await download,raw=await readFile(await d.path(),'utf8'),data=JSON.parse(raw);
    assert.equal(data.format,'xen-workstation-project-v1');assert.equal(data.music.events[0].pitch.kind,'absolute');
    assert.equal(data.music.events.length,1);
    await page.locator('#file').setInputFiles({name:'project.json',mimeType:'application/json',buffer:Buffer.from(raw)});
    await page.locator('#status').filter({hasText:'Project loaded.'}).waitFor();
    // The portable bundle includes the actual tonal authoring controls.
    await reveal(page,'tonal-panel');
    await page.locator('#tonal-panel > summary').click();await page.locator('#tonal-create > summary').click();
    await page.locator('#tonal-ed-preset').selectOption('13');await page.locator('#tonal-reference-id').fill('tritave');
    await page.locator('#tonal-preview-create').click();await page.locator('#tonal-preview').waitFor();await page.locator('#tonal-commit').click();
    await page.locator('[data-tonal-ref=tritave]').waitFor();
    const refDownload=page.waitForEvent('download');await page.locator('#save').click();
    const refDoc=JSON.parse(await readFile(await (await refDownload).path(),'utf8'));
    assert.equal(refDoc.pitchContext.references[0].source.period,'3:1/1');assert.equal(refDoc.pitchContext.references[0].source.members.length,13);
    assert.deepEqual(refDoc.music,data.music);assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
    console.log('PASS portable offline tonal reference authoring: '+name);
    await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();
    await editCommand(page,'select-all');
    await openCommands(page,'selection-menu');
    await page.locator('#identity-controls > summary').click();
    await page.locator('#identity-target-kind').selectOption('degree');
    await page.locator('#identity-target-reference').selectOption('tritave');
    await page.locator('#identity-target-member').selectOption('step-7');
    await page.locator('#identity-preview-bind').click();await page.locator('#identity-preview').waitFor();
    await page.locator('#identity-apply').click();
    const boundDownload=page.waitForEvent('download');await page.locator('#save').click();
    const boundDoc=JSON.parse(await readFile(await (await boundDownload).path(),'utf8'));
    assert.deepEqual(boundDoc.music.events[0].pitch.anchor,{kind:'degree',referenceId:'tritave',memberId:'step-7',periodIndex:'0'});
    assert.deepEqual(boundDoc.music.events[0].time,refDoc.music.events[0].time);
    assert.equal(boundDoc.music.events[0].pitch.knots.length,refDoc.music.events[0].pitch.knots.length);
    await openCommands(page,'selection-menu');
    await page.locator('#identity-preview-detach').click();await page.locator('#identity-preview').waitFor();await page.locator('#identity-apply').click();
    const detachedDownload=page.waitForEvent('download');await page.locator('#save').click();
    const detached=JSON.parse(await readFile(await (await detachedDownload).path(),'utf8'));
    assert.equal(detached.music.events[0].pitch.kind,'absolute');assert.deepEqual(detached.music.events[0].time,refDoc.music.events[0].time);
    for(let i=0;i<detached.music.events[0].pitch.knots.length;i++)assert.ok(Math.abs(detached.music.events[0].pitch.knots[i].pitch-refDoc.music.events[0].pitch.knots[i].pitch)<1e-8);
    assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
    console.log('PASS portable offline identity bind/detach: '+name);
    await openCommands(page,'selection-menu');
    await page.locator('#transform-controls > summary').click();await page.locator('#transform-kind').selectOption('ed');await page.locator('#transform-period').fill('3/1');await page.locator('#transform-divisions').fill('13');await page.locator('#transform-steps').fill('1');
    await page.locator('#transform-prepare').click();await page.locator('#transform-preview').waitFor();await page.locator('#transform-apply').click();
    const transDownload=page.waitForEvent('download');await page.locator('#save').click();const trans=JSON.parse(await readFile(await (await transDownload).path(),'utf8'));
    assert.deepEqual(trans.music.events[0].time,detached.music.events[0].time);assert.equal(trans.music.events[0].pitch.kind,'absolute');
    for(let i=0;i<trans.music.events[0].pitch.knots.length;i++)assert.ok(Math.abs(trans.music.events[0].pitch.knots[i].pitch-detached.music.events[0].pitch.knots[i].pitch-1200*Math.log2(3)/13)<1e-8);
    assert.deepEqual(errors,[]);assert.deepEqual(network,[]);console.log('PASS portable offline exact ED transformation: '+name);
    // Exercise the actual self-contained file release with storage denied.
    const fallback=await browser.newPage({viewport:{width:1100,height:850},acceptDownloads:true});
    try{
      await fallback.route(/^https?:/i,route=>route.abort());
      await fallback.addInitScript(()=>Object.defineProperty(window,'indexedDB',{configurable:true,value:undefined}));
      await fallback.goto(url);await fallback.locator('#status').filter({hasText:'Ready.'}).waitFor();
      await fallback.locator('#recovery-status[data-state=unavailable]').waitFor();
      await fallback.locator('#file').setInputFiles({name:'project.json',mimeType:'application/json',buffer:Buffer.from(raw)});
      await fallback.locator('#status').filter({hasText:'Project loaded.'}).waitFor();
      const fallbackDownload=fallback.waitForEvent('download');await fallback.locator('#save').click();
      assert.deepEqual(JSON.parse(await readFile(await (await fallbackDownload).path(),'utf8')),data);
      console.log('PASS portable offline storage-denied manual round trip: '+name);
    }finally{await fallback.close();}
    console.log('PASS portable offline file startup, draw, audio clock, stop, save/load: '+name);
  }catch(error){failed++;console.error('FAIL '+name,error);if(page){
    console.error('Status:',await page.locator('#status').textContent({timeout:2000}).catch(()=>'<unavailable>'));
    console.error('Native context diagnostics:',await page.evaluate(()=>window.__xenAudioContexts?.map(ctx=>({
      state:ctx.state,processing:ctx.currentTime,baseLatency:ctx.baseLatency,outputLatency:ctx.outputLatency,
      timestamp:ctx.getOutputTimestamp?.(),performanceMs:performance.now()
    }))).catch(e=>String(e)));
  }}
  finally{if(browser)await browser.close();}
}
assert.equal(failed,0,'portable browser failures');
