import assert from 'node:assert/strict';
import {engines} from './engines.mjs';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const playwright=process.env.PLAYWRIGHT_MODULE?await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href):await import('playwright');
const reportOnly=process.argv.includes('--report-only');
const dir=await mkdtemp(join(tmpdir(),'xen-native-audio-'));
const html=join(dir,'probe.html');
await writeFile(html,`<!doctype html><meta charset="utf-8"><button id="start">Start audio</button>
<script>
window.result={samples:[],activation:null,resume:'not requested'};
let ctx;
document.querySelector('#start').onclick=()=>{
  result.activation=navigator.userActivation?.isActive??null;
  try {
    ctx=new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'});
    const sample=()=>{
      let timestamp;try{timestamp=ctx.getOutputTimestamp?.()}catch(e){timestamp={error:String(e)}}
      result.samples.push({state:ctx.state,processing:ctx.currentTime,performanceMs:performance.now(),
        timestamp,baseLatency:ctx.baseLatency,outputLatency:ctx.outputLatency});
    };
    const osc=ctx.createOscillator(),gain=ctx.createGain();
    osc.frequency.value=330;gain.gain.value=.05;osc.connect(gain);gain.connect(ctx.destination);
    osc.start();sample();
    ctx.resume().then(()=>{result.resume='resolved'},e=>{result.resume=String(e)});
    let n=0;const timer=setInterval(()=>{sample();if(++n>=15){clearInterval(timer);osc.stop();ctx.close();result.done=true;}},200);
  }catch(e){result.error=String(e);result.done=true;}
};
</script>`);
let failures=0;
try{
  for(const name of engines()){
    let browser;
    try{
      browser=await playwright[name].launch({headless:true});
      const page=await browser.newPage();
      await page.goto(pathToFileURL(html).href);
      await page.locator('#start').click();
      await page.waitForFunction(()=>window.result.done,{},{timeout:8000});
      const data=await page.evaluate(()=>window.result);
      const running=data.samples.filter(x=>x.state==='running');
      const progress=running.length>1?running.at(-1).processing-running[0].processing:0;
      console.log('NATIVE AUDIO '+name+' '+JSON.stringify({resume:data.resume,activation:data.activation,progress,error:data.error,samples:data.samples}));
      assert.equal(data.resume,'resolved');assert.ok(progress>.5,'native processing clock failed to advance');
      console.log('PASS native audio: '+name);
    }catch(e){failures++;console.error('FAIL native audio: '+name+' '+e.message);}
    finally{await browser?.close();}
  }
}finally{await rm(dir,{recursive:true,force:true});}
if(!reportOnly)assert.equal(failures,0,'native browser audio prerequisite failed');
