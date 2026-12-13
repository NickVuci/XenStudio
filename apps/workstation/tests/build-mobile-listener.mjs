// Test-only listening page. Uses the same accepted decoder, realization and transport.
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const dir=resolve(root,'dist/mvp-test-projects');
const manifest=JSON.parse(await readFile(resolve(dir,'manifest.json'),'utf8'));
const entries=await Promise.all(manifest.map(async item=>({...item,wire:await readFile(resolve(dir,item.name+'.json'),'utf8')})));
const js=String.raw`
import {decodePitchDocument} from './apps/workstation/pitch-document.mjs';
import {realizePitchContourProject} from './packages/xen-music/index.mjs';
import {createXenAudioEngine} from './packages/xen-audio/index.mjs';
import {createXenTransport} from './packages/xen-transport/index.mjs';
const items=__B04_PROJECTS__;
const $=id=>document.getElementById(id);
let doc=null,project=null,index=0,duration=0,position=0;
const audio=createXenAudioEngine({onError:e=>status('Audio: '+e.message,true)});
audio.setMasterVolume(.65);
function status(msg,error=false){$('status').textContent=msg;$('status').dataset.error=String(error);}
function clickConfig(){
 if(!doc?.rhythm||!$('clicks').checked)return null;
 return {collection:doc.rhythm,tempoMap:doc.project.tempoMap,options:{coincidence:'separate',streams:doc.rhythm.grids.map((e,i)=>({id:e.id,selection:[{gridId:e.id,levelId:'cycle'},...e.grid.levels.filter(l=>l.role==='pulse').map(l=>({gridId:e.id,levelId:l.id}))],frequencyHz:660+i*110,accentHz:990+i*165,gain:.065}))}};
}
const transport=createXenTransport({audio,getMetronome:clickConfig,onChange:s=>{
 if(s.error)status(s.error.message??String(s.error),true);
 else if(s.state==='finished')status('Finished — play again or choose another project.');
 else if(s.state==='playing')status('Playing');
 else if(s.state==='starting')status('Starting audio…');
 else if(s.reason==='paused')status('Paused');
 $('play').textContent=['playing','starting'].includes(s.state)?'Pause':'Play';
},onNotice:()=>status('Timing warning: late note.',true)});
const titles=['Freeform contours','12edo','22edo','Just intonation','5L 2s MOS','13edt · tritave','Concurrent tonal references','Symbolic anchors','Xen Rhythm · variable tempo','Performance stress test'];
function clock(t){return Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');}
const canvas=$('plot'),ctx=canvas.getContext('2d');
function draw(){
 if(!project)return;
 const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
 if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 const events=project.events,all=events.flatMap(e=>e.pitchCurve.map(k=>k.pitch));
 const low=Math.min(...all)-100,high=Math.max(...all)+100;
 const x=t=>10+t/Math.max(duration,.1)*(w-20),y=p=>h-10-(p-low)/(high-low)*(h-20);
 ctx.strokeStyle='#283343';ctx.lineWidth=1;
 for(let t=0;t<duration;t+=Math.max(1,Math.ceil(duration/10))){ctx.beginPath();ctx.moveTo(x(t),0);ctx.lineTo(x(t),h);ctx.stroke();}
 ctx.strokeStyle='#8bd7ca';ctx.lineWidth=2.3;ctx.lineCap='round';
 for(const e of events){ctx.beginPath();e.pitchCurve.forEach((k,i)=>{const xx=x(e.start+k.offsetSeconds),yy=y(k.pitch);i?ctx.lineTo(xx,yy):ctx.moveTo(xx,yy);});ctx.lineTo(x(e.start+e.duration),y(e.pitchCurve.at(-1).pitch));ctx.stroke();}
 ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(x(position),0);ctx.lineTo(x(position),h);ctx.stroke();
}
function load(i){
 transport.stop();index=i;const item=items[i];
 try{doc=decodePitchDocument(item.wire);project=realizePitchContourProject(doc.project);duration=Math.max(0,...project.events.map(e=>e.start+e.duration));position=0;
 $('name').textContent=titles[i]??item.name;$('description').textContent=item.description;$('meta').textContent=item.events+' events · '+item.knots+' native knots · '+duration.toFixed(1)+' s';
 $('seek').max=duration;$('seek').value=0;$('clicks').disabled=!doc.rhythm;$('clicks').checked=!!doc.rhythm;$('total').textContent=clock(duration);
 document.querySelectorAll('[data-index]').forEach(b=>b.setAttribute('aria-current',String(Number(b.dataset.index)===i)));
 status('Ready — tap Play.');draw();
 }catch(e){project=null;status('Unable to load project: '+e.message,true);}
}
items.forEach((item,i)=>{const b=document.createElement('button');b.className='track';b.dataset.index=i;
 const num=document.createElement('span');num.className='num';num.textContent=String(i+1).padStart(2,'0');
 const label=document.createElement('span');label.textContent=titles[i]??item.name;b.append(num,label);b.onclick=()=>load(i);$('list').append(b);});
$('play').onclick=async()=>{if(!project)return;try{if(['playing','starting'].includes(transport.snapshot().state))transport.pause();else await transport.play(project);}catch(e){status(e.message,true);}};
$('stop').onclick=()=>{transport.stop();status('Stopped');};
$('seek').onchange=()=>{if(project)try{void transport.seek(Number($('seek').value),project);}catch(e){status(e.message,true);}};
$('volume').oninput=()=>audio.setMasterVolume(Number($('volume').value));
$('clicks').onchange=()=>{transport.stop();status('Metronome updated — tap Play.');};
$('previous').onclick=()=>load((index+items.length-1)%items.length);$('next').onclick=()=>load((index+1)%items.length);
$('download').onclick=()=>{const a=document.createElement('a'),url=URL.createObjectURL(new Blob([items[index].wire],{type:'application/json'}));a.href=url;a.download=items[index].name+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&['playing','starting'].includes(transport.snapshot().state))transport.pause();});
let seeking=false;$('seek').addEventListener('pointerdown',()=>seeking=true);for(const t of ['pointerup','pointercancel','change'])$('seek').addEventListener(t,()=>seeking=false);
let last=-1;function tick(){position=transport.currentPosition();if(!seeking)$('seek').value=Math.min(duration,position);$('elapsed').textContent=clock(position);if(position!==last){draw();last=position;}requestAnimationFrame(tick);}
window.addEventListener('resize',draw);load(0);requestAnimationFrame(tick);
`;
const bundled=await build({stdin:{contents:js,resolveDir:root,sourcefile:'b04-mobile-listener.mjs',loader:'js'},bundle:true,format:'iife',platform:'browser',target:'es2022',write:false,define:{__B04_PROJECTS__:JSON.stringify(entries)}});
const script=bundled.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#10151d"><title>XenStudio Listening Lab</title><style>
*{box-sizing:border-box}body{margin:0;background:#10151d;color:#edf3f8;font:16px system-ui,sans-serif;padding:16px 16px max(24px,env(safe-area-inset-bottom))}main{max-width:600px;margin:auto}h1{font-size:24px;margin:0 0 4px}h2{font-size:22px;margin:0}p{line-height:1.45;color:#b6c2d0}small,.muted{color:#aab8c8;font-size:13px}section{background:#19212d;border:1px solid #303d4e;border-radius:15px;padding:16px;margin:16px 0}button{font:inherit;color:inherit;border:1px solid #455466;border-radius:10px;background:#253242;min-height:48px;padding:8px 12px;touch-action:manipulation}button:active{background:#3b5063}button:focus-visible{outline:2px solid #8bd7ca}button.primary{background:#8bd7ca;color:#10252a;font-weight:700;border:0;flex:2}button:disabled{opacity:.45}.row{display:flex;gap:8px;align-items:center}.row>*{flex:1}.track{display:flex;width:100%;gap:14px;align-items:center;text-align:left;background:transparent;border-color:transparent;border-bottom:1px solid #303d4e;border-radius:0}.track[aria-current=true]{background:#263c45;border-radius:10px;color:#b9f5e9}.num{font-variant-numeric:tabular-nums;font-size:13px;color:#aab8c8}canvas{display:block;width:100%;height:160px;background:#111923;border-radius:10px;margin:14px 0}input[type=range]{width:100%;min-height:40px;accent-color:#8bd7ca}input[type=checkbox]{width:22px;height:22px;accent-color:#8bd7ca}label{display:flex;align-items:center;gap:10px;min-height:44px}.time{display:flex;justify-content:space-between;font-variant-numeric:tabular-nums;font-size:13px;color:#b6c2d0}#status{min-height:24px;font-size:14px;color:#8bd7ca}#status[data-error=true]{color:#ffb29b}#download{width:100%;margin-top:12px}#list{padding:4px 8px}
</style></head><body><main><header><small>RELEASE CANDIDATE · B.04 TEST ONLY</small><h1>XenStudio Listening Lab</h1><p class="muted">Accepted engine · original test projects · read-only playback</p></header><section><h2 id="name"></h2><p id="description"></p><small id="meta"></small><canvas id="plot" aria-label="Pitch-time visualization"></canvas><div class="time"><span id="elapsed">0:00</span><span id="total">0:00</span></div><input id="seek" aria-label="Playback position" type="range" min="0" max="1" step=".01" value="0"><div class="row"><button id="previous" aria-label="Previous project">Prev</button><button id="play" class="primary">Play</button><button id="stop">Stop</button><button id="next" aria-label="Next project">Next</button></div><p id="status" role="status"></p><label>Volume <input id="volume" type="range" min="0" max="1" step=".01" value=".65" aria-label="Master volume"></label><label><input id="clicks" type="checkbox"> Metronome / rhythmic streams</label><button id="download">Save original XenStudio project (.json)</button></section><section id="list" aria-label="Test projects"></section><p class="muted">Listening only. Root retuning, anchor edits and full device acceptance require the workstation. Playback pauses when the page is hidden.</p></main><script>${script}</script></body></html>`;
const out=resolve(root,'dist/mobile-listener');await mkdir(out,{recursive:true});await writeFile(resolve(out,'index.html'),html);
console.log('Built mobile listening page with '+entries.length+' canonical projects.');
