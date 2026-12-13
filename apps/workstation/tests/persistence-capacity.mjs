// Separate process per fixture, measured decoding only; all fixtures round-trip.
// RSS high water includes fixture construction and the runtime, not just decode.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {decodePitchDocument,encodePitchDocument} from '../pitch-document.mjs';
import {realizePitchContourProject,pitchAt} from '../../../packages/xen-music/index.mjs';
const tempoMap={format:'xen-tempo-map-v1',startSeconds:'0/1',points:[{beat:'0/1',bpm:'60/1',interpolation:'linear-bpm'},{beat:'2/1',bpm:'120/1',interpolation:'step'}]};
const mode=process.argv[2],size=process.argv[3];
if(!mode){
 for(const kind of ['absolute','symbolic','mixed'])for(const tier of ['representative','near-limit']){
  const p=spawnSync(process.execPath,['--expose-gc',fileURLToPath(import.meta.url),kind,tier],{stdio:'inherit',timeout:120000});
  if(p.error)throw p.error;if(p.status!==0)process.exit(p.status??1);
 }
}else{
 const large=size==='near-limit',symbolic=mode!=='absolute',mixed=mode==='mixed';
 const count=mode==='absolute'?(large?15625:10000):mixed?(large?16000:1000):(large?4096:512);
 const roots=symbolic?Array.from({length:large?64:4},(_,i)=>({id:'root'+i,hz:220+i})):null;
 const refs=symbolic?Array.from({length:large?32:4},(_,i)=>({id:'ref'+i,rootId:'root'+i,source:{kind:'tuning',tuningId:'t'+i,period:'2:1/1',origin:'',members:Array.from({length:large?128:32},(_,j)=>({id:'m'+j,interval:j%128===0?'':'2:'+(j%128)+'/128'})).map(x=>{
  if(!x.interval)return x;let n=Number(x.interval.split(':')[1].split('/')[0]),d=128;while(n%2===0){n/=2;d/=2;}return {...x,interval:'2:'+n+'/'+d};
 })}})):null;
 const events=Array.from({length:count},(_,i)=>{
  const beats=mixed&&i%2===0,anchored=symbolic&&(!mixed||i%4===0),ref=refs?.[i%refs.length],member=ref?.source.members[i%ref.source.members.length];
  const knots=mode==='absolute'?(large?16:10):mixed?(beats?2:(large?24:8)):(large?8:4);
  const time=beats?{kind:'beats',startBeat:'0/1',durationBeats:'2/1'}:{kind:'seconds',start:i*.01,duration:1};
  const curve=Array.from({length:knots},(_,j)=>({... (beats?{offsetBeats:j===0?'0/1':'2/1'}:{offsetSeconds:j/knots}),[anchored?'cents':'pitch']:anchored?j*3:10000+j*3}));
  return {id:'event'+i,time,amplitude:.1,pitch:anchored?{kind:'anchored',anchor:{kind:'degree',referenceId:ref.id,memberId:member.id,periodIndex:'0'},knotIndex:0,displacementCents:12.5,knots:curve}:{kind:'absolute',knots:curve}};
 });
 const wire={format:'xen-workstation-project-v1',pitchContext:symbolic?{format:'xen-pitch-context-v1',roots,references:refs}:null,music:{format:'xen-music-contour-v1',tempoMap:mixed?tempoMap:null,events},rhythm:null};
 const input=JSON.stringify(wire),nativeKnots=events.reduce((n,e)=>n+e.pitch.knots.length,0);
 global.gc?.();const before=process.memoryUsage(),start=performance.now(),d=decodePitchDocument(input),decodeMs=performance.now()-start,after=process.memoryUsage(),rss=process.resourceUsage().maxRSS;
 assert.equal(d.project.events.length,count);const realized=realizePitchContourProject(d.project);
 const realizedKnots=realized.events.reduce((n,e)=>n+e.pitchCurve.length,0);
 if(mixed){
  const event=realized.events[0],base=1200*Math.log2(220)+12.5;
  for(let j=0;j<=2000;j++){const t=2*Math.log(2)*j/2000,b=2*Math.expm1(t/2);assert.ok(Math.abs(pitchAt(event,Math.min(t,event.duration))-(base+1.5*b))<=.100001);}
 }
 console.log('PERSISTENCE_CAPACITY '+JSON.stringify({mode,size,events:count,nativeKnots,realizedKnots,roots:roots?.length??0,references:refs?.length??0,members:refs?.reduce((n,r)=>n+r.source.members.length,0)??0,bytes:Buffer.byteLength(input),decodeMs:Math.round(decodeMs),heapDeltaMiB:Math.round((after.heapUsed-before.heapUsed)/1048576*10)/10,rssDeltaMiB:Math.round((after.rss-before.rss)/1048576*10)/10,processMaxRSSKiB:rss,node:process.version,platform:process.platform,arch:process.arch}));
 // Avoid holding several large decoded copies simultaneously on CI.
 if(large&&mode==='absolute'){
  wire.music.events.at(-1).pitch.knots.push({offsetSeconds:.99,pitch:10000});
  assert.throws(()=>decodePitchDocument(JSON.stringify(wire)),/aggregate native point limit/);
  wire.music.events.at(-1).pitch.knots.pop();
 }
 const encoded=encodePitchDocument(d);
 assert.equal(encodePitchDocument(decodePitchDocument(encoded)),encoded);
}
