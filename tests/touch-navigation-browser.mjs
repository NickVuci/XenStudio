import {showBars} from './reveal-helper.mjs';
import assert from 'node:assert/strict';

// Chromium's multi-contact API exercises real pointer capture and cancellation. Just wider than a phone, where the tools
// are; a phone has the hand tool instead (phone-browser.mjs).
export async function verifyTouchNavigation(browser,url){
 const page=await browser.newPage({viewport:{width:620,height:844},hasTouch:true,isMobile:true});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const q=s=>page.locator(s);
 const read=()=>page.evaluate(()=>{
  const number=id=>Number(document.getElementById(id).value);
  return {start:number('view-start'),span:number('view-end')-number('view-start'),
   low:number('view-low'),range:Math.log2(number('view-high')/number('view-low'))};
 });
 try{
  // Prime a browser-specific calibration and check that a fresh visit restores it.
  const calibrated=new URL(url);
  calibrated.searchParams.set('xen-sync-ms','110');
  await page.goto(calibrated.href);
  await q('#status').filter({hasText:'Ready.'}).waitFor();
  assert.equal(new URL(page.url()).searchParams.has('xen-sync-ms'),false);
  await page.reload();
  await q('#status').filter({hasText:'Ready.'}).waitFor();
  assert.equal(await q('#sync-delay').inputValue(),'110');
  assert.match(await q('#sync-info').textContent(),/Extra delay: 110 ms/);
  await q('[aria-controls=more-menu]').tap();
  await q('#audio-sync > summary').tap();
  await q('#reset-sync').tap();
  await page.addInitScript(()=>{
   window.__drawStarts=[];
   const original=OscillatorNode.prototype.start;
   OscillatorNode.prototype.start=function(...args){
    window.__drawStarts.push(this.context.currentTime);
    return original.apply(this,args);
   };
  });
  await page.goto(url);
  await q('#status').filter({hasText:'Ready.'}).waitFor();
  assert.equal(await q('#sync-delay').inputValue(),'0');
  await showBars(page);
  const bar=await q('#time-navigator').boundingBox();
  assert.ok(bar.width>150);
  for(const id of ['view-start','time-in','time-out','view-end']){
   const b=await q('#'+id).boundingBox();
   assert.ok(Math.abs((b.y+b.height/2)-(bar.y+bar.height/2))<3);
  }
  const client=await page.context().newCDPSession(page);
  const send=(type,...touchPoints)=>client.send('Input.dispatchTouchEvent',{type,touchPoints});
  for(const tool of ['note','curve','select','pan']){
   if(tool==='pan')await q('#canvas').press('h');
   else {await q('#draw-tool').tap();await q('[data-tool='+tool+']').tap();}
   for(const focus of [false,true]){
    if(focus)await q('#focus-canvas').tap();
    const box=await q('#canvas').boundingBox();
    const at=(id,x,y)=>({id,x:Math.round(box.x+x*box.width),y:Math.round(box.y+y*box.height)});
    const pair=[at(1,.47,.43),at(2,.67,.57)];
    const before=await read();
    await send('touchStart',...pair);
    await send('touchMove',at(1,.39,.37),at(2,.75,.63));
    await send('touchEnd');
    const zoom=await read();
    assert.ok(zoom.span<before.span&&zoom.range<before.range,tool+' zoom, focus '+focus);
    await send('touchStart',...pair);
    await send('touchMove',...pair.map(p=>({...p,x:p.x-20,y:p.y+30})));
    await send('touchEnd');
    const pan=await read();
    assert.ok(pan.start>zoom.start&&pan.low>zoom.low);
    assert.ok(Math.abs(pan.span-zoom.span)<.0001&&Math.abs(pan.range-zoom.range)<.0001);
    await send('touchStart',...pair);
    await send('touchMove',at(1,.50,.45),at(2,.64,.55));
    await send('touchEnd');
    const wider=await read();
    assert.ok(wider.span>pan.span&&wider.range>pan.range);
    assert.equal(await q('.event').count(),0);
    assert.ok(await q('#undo').isDisabled());
    if(focus)await q('#exit-focus').tap();
    await q('[aria-controls=view-menu]').tap();await q('#reset-camera').tap();
   }
  }
  assert.equal(await page.evaluate(()=>__drawStarts.length),0,'simultaneous pinch must stay silent');
  await q('#draw-tool').tap();await q('[data-tool=note]').tap();
  await q('#focus-canvas').tap();
  const a={x:150,y:360,id:1},b={x:240,y:450,id:2};
  await page.touchscreen.tap(a.x,a.y);
  await page.waitForFunction(()=>__drawStarts.length===1);
  await q('#undo').tap();
  // Count frames instead of asserting a wall-clock threshold on a shared runner.
  await send('touchStart',a);
  const starts=await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(__drawStarts.length))));
  assert.equal(starts,2,'a held note must start by the next paint without waiting for movement');
  await send('touchMove',{...a,x:180});
  await q('.event.draft').waitFor({state:'attached'});
  await send('touchStart',{...a,x:180},b);
  await send('touchMove',a,b);
  await send('touchCancel');
  assert.equal(await q('.event').count(),0);
  await page.touchscreen.tap(170,370);
  assert.equal(await q('.event.selected').count(),1);
  const note=await q('.event.selected').getAttribute('data-event-id');
  await send('touchStart',a,b);
  await send('touchMove',{...a,x:110},{...b,x:300});
  await send('touchEnd');
  assert.equal(await q('.event.selected').getAttribute('data-event-id'),note);
  await q('#undo').tap();
  assert.equal(await q('.event').count(),0);
  await q('#redo').tap();
  assert.equal(await q('.event').count(),1);
  for(const [width,height] of [[620,844],[844,390],[601,640]]){
   await page.setViewportSize({width,height});
   const bar=await q('.roll-controls').boundingBox();
   assert.ok(bar&&bar.y+bar.height===height);
   assert.deepEqual(await q('#canvas').boundingBox(),{x:0,y:0,width,height:bar.y});
   await q('#draw-tool').tap();await q('[data-tool=select]').tap();
   await q('#stop').tap();
  }
  await q('#exit-focus').tap();
  await q('#undo').tap();
  assert.equal(await q('.event').count(),0);
  await page.setViewportSize({width:620,height:844});
  await q('#focus-canvas').tap();
  const centre=async selector=>{
   const rect=await q(selector).boundingBox();
   return {id:1,x:Math.round(rect.x+rect.width/2),y:Math.round(rect.y+rect.height/2)};
  };
  for(const mode of ['curve','select','note']){
   await send('touchStart',await centre('#draw-tool'));
   await q('#draw-choices').waitFor({timeout:2000});
   await send('touchMove',await centre('[data-tool='+mode+']'));
   await send('touchEnd');
   assert.equal(await q('[data-tool='+mode+']').getAttribute('aria-pressed'),'true');
   assert.ok(await q('#draw-choices').isHidden());
  }
  const at=(x,y)=>({id:1,x,y});
  for(const y of [250,350]){
   await send('touchStart',at(125,y));
   await send('touchMove',at(245,y));
   await send('touchEnd');
  }
  await q('#draw-tool').tap();await q('[data-tool=curve]').tap();
  await send('touchStart',at(125,410));
  await send('touchMove',at(245,490));
  await send('touchEnd');
  assert.equal(await q('.event').count(),3);
  await q('#erase').tap();
  await send('touchStart',at(185,250));
  await send('touchMove',at(185,490));
  await q('.event.erasing').first().waitFor({state:'attached',timeout:1500});
  await send('touchCancel');
  assert.equal(await q('.event').count(),3,'cancelled swipe keeps notes');
  await send('touchStart',at(185,250));
  await send('touchMove',at(185,490));
  await send('touchEnd');
  assert.equal(await q('.event').count(),0,'one sweep hits notes and curves between touch samples');
  await q('#undo').tap();
  assert.equal(await q('.event').count(),3,'a single undo restores the whole stroke');
  await page.touchscreen.tap(185,250);
  assert.equal(await q('.event').count(),2);
  await q('#erase').tap();
  assert.equal(await q('[data-tool=curve]').getAttribute('aria-pressed'),'true');
  // Selection is additive on touch without a mode checkbox, even in Focus.
  await q('#draw-tool').tap();await q('[data-tool=select]').tap();
  const paths=()=>q('.event').evaluateAll(els=>els.map(el=>el.getAttribute('d')));
  const tap=(x,y)=>page.touchscreen.tap(x,y);
  const drag=async(a,b)=>{await send('touchStart',a);await send('touchMove',b);await send('touchEnd');};
  await tap(185,350);await tap(185,450);
  assert.equal(await q('#quick-count').textContent(),'2 selected');
  await tap(185,450);
  assert.equal(await q('.event.selected').count(),1);
  await drag(at(95,390),at(260,510));
  assert.equal(await q('.event.selected').count(),2,'box adds to the previous selection');
  const pairBefore=await paths();
  await drag(at(185,350),at(205,365));
  assert.equal(await q('.event.selected').count(),2);
  assert.ok((await paths()).every((d,i)=>d!==pairBefore[i]),'both selected events moved');
  await q('#undo').tap();assert.deepEqual(await paths(),pairBefore);
  await tap(280,225);assert.equal(await q('.event.selected').count(),0);
  await tap(185,350);
  const grip=await centre('[data-resize-id]');
  await drag(grip,{...grip,x:grip.x+24});
  assert.notDeepEqual(await paths(),pairBefore,'endpoint drag resizes the note');
  await q('#undo').tap();await tap(280,225);
  await q('#quick-select').tap();
  assert.ok(await q('#paste-notes').isHidden());
  await q('#copy-notes').tap();assert.ok(await q('#paste-notes').isVisible());
  await q('#deselect').tap();assert.equal(await q('.event.selected').count(),0);
  await q('#quick-select').tap();
  await q('#quick-delete').tap();assert.equal(await q('.event').count(),0);
  await q('#undo').tap();assert.equal(await q('.event').count(),2);
  assert.deepEqual(errors,[]);
  console.log('Two-finger pan and zoom passed in every tool and Focus, including draft cancellation and single-touch recovery.');
 }finally{await page.close();}
}
