import assert from 'node:assert/strict';

// Use a real audio graph. Model a phone that throttles hidden timers beyond
// XenCore's scheduling window and exposes lock-screen actions to the user.
export async function verifyBackgroundPlayback(browser,url){
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(15000);
  try{
    await page.addInitScript(()=>{
      window.remote={};
      Object.defineProperty(navigator,'audioSession',{value:{type:'auto'}});
      Object.defineProperty(navigator,'mediaSession',{value:{
        setActionHandler(name,handler){window.remote[name]=handler;}
      }});
      window.hideStudio=hidden=>{
        Object.defineProperty(document,'hidden',{value:hidden,configurable:true});
        document.dispatchEvent(new Event('visibilitychange'));
      };
      const delay=window.setTimeout;
      window.setTimeout=(fn,ms,...args)=>delay(fn,document.hidden&&ms<=150?3000:ms,...args);
      window.starts=[];
      const start=OscillatorNode.prototype.start;
      OscillatorNode.prototype.start=function(when){
        if(document.hidden)window.starts.push(when);
        return start.call(this,when);
      };
    });
    await page.goto(url);
    await page.locator('#status').filter({hasText:'Ready.'}).waitFor();
    const events=Array.from({length:6},(_,i)=>({
      id:'test'+i,time:{kind:'seconds',start:i*.25,duration:.18},amplitude:.08,
      pitch:{kind:'absolute',knots:[{offsetSeconds:0,pitch:9200}]}
    }));
    const doc={format:'xen-workstation-project-v1',pitchContext:null,
      music:{format:'xen-music-contour-v1',tempoMap:null,events},rhythm:null};
    await page.locator('#file').setInputFiles({name:'background.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});
    await page.locator('#status').filter({hasText:'Project loaded.'}).waitFor();
    await page.evaluate(()=>document.getElementById('loop').click());
    await page.locator('#play').click();
    const state=()=>page.locator('#playback-status').textContent();
    await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
    await page.evaluate(()=>window.hideStudio(true));
    assert.equal(await state(),'Playing.');
    assert.equal(await page.evaluate(()=>navigator.audioSession.type),'playback');
    // More than a full pass of future notes, each scheduled exactly once.
    await page.waitForFunction(()=>window.starts.length>=8);
    const times=await page.evaluate(()=>window.starts);
    for(let i=1;i<times.length;i++)assert.ok(times[i]-times[i-1]>.15&&times[i]-times[i-1]<.3);
    await page.evaluate(()=>window.remote.pause());
    assert.equal(await state(),'Paused.');
    assert.equal(await page.evaluate(()=>navigator.mediaSession.playbackState),'paused');
    await page.evaluate(()=>window.remote.play());
    await page.waitForFunction(()=>document.getElementById('playback-status').textContent==='Playing.');
    await page.evaluate(()=>window.hideStudio(false));
    await page.waitForTimeout(900);
    assert.equal(await state(),'Playing.');
    await page.evaluate(()=>window.remote.stop());
    assert.equal(await state(),'Stopped.');
    assert.equal(await page.evaluate(()=>window.remote.play),null);
    await page.evaluate(()=>{
      document.getElementById('loop').click();
      document.getElementById('play').click();
      window.hideStudio(true); // still preparing audio
    });
    await page.waitForFunction(()=>document.getElementById('playback-status').textContent==='Playback finished.');
    await page.evaluate(()=>window.hideStudio(false));
    assert.equal(await page.evaluate(()=>navigator.mediaSession.playbackState),'none');
    assert.equal(await state(),'Playback finished.');
    await page.locator('#play').click();
    await page.locator('#playback-status').filter({hasText:'Playing.'}).waitFor();
    await page.evaluate(()=>{
      window.hideStudio(true);
      window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
      window.hideStudio(false);
      window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    });
    assert.equal(await state(),'Paused.','navigating away still stops playback');
    assert.deepEqual(errors,[]);
  }finally{await page.close();}
}
