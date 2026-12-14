import {takeEnd,playTakes} from './take-audio.mjs';
import {createXenAudioEngine} from '../../packages/xen-audio/index.mjs';
import {offlineAdapter} from '../../packages/xen-audio/offline.mjs';
import {toAudioEvents,projectDuration} from '../../packages/xen-music/index.mjs';
import {soundPlayback} from './sound-playback.mjs';

export function stereoWav(buffer,start,end){
 const frames=end-start,bytes=new Uint8Array(44+frames*4),data=new DataView(bytes.buffer);
 const word=(i,n)=>data.setUint16(i,n,true),long=(i,n)=>data.setUint32(i,n,true);
 const label=(i,s)=>bytes.set(new TextEncoder().encode(s),i);
 label(0,'RIFF');long(4,bytes.length-8);label(8,'WAVEfmt ');long(16,16);
 word(20,1);word(22,2);long(24,buffer.sampleRate);long(28,4*buffer.sampleRate);
 word(32,4);word(34,16);label(36,'data');long(40,4*frames);
 for(let channel=0;channel<2;channel++){
  const samples=buffer.getChannelData(channel);
  for(let i=0;i<frames;i++){
   const v=samples[start+i];
   if(!Number.isFinite(v))throw Error('Non-finite sample in rendered mix.');
   data.setInt16(44+4*i+2*channel,Math.round(Math.max(-1,Math.min(1,v))*32767),true);
  }
 }
 return bytes;
}

// Chunked scheduling (XenSound audit 2026-12-13, F-03 / G-1.1): each window of CHUNK seconds is
// scheduled while the render is suspended LEAD seconds before it, so only voices near the render
// position exist and export cost grows with the number of notes, not notes x song length. Output equals
// upfront scheduling up to float summation order. Without OfflineAudioContext.suspend() (or with
// chunked:false) every note is scheduled before rendering, as before.
// ready() (XenSound's audio.processorsReady) is awaited after each window, before the render resumes:
// offline rendering runs far faster than real time, so LEAD is only milliseconds of wall time, and a
// voice whose audio processor was not constructed by then would start late (XenSound Stage 1, 1.1).
const CHUNK=1,LEAD=0.25;
export function scheduleInWindows(ctx,events,scheduleBatch,errors,{chunked=true,ready=()=>undefined}={}){
 const sorted=[...events].sort((a,b)=>a.onsetAudioSeconds-b.onsetAudioSeconds);
 let next=0;
 const until=to=>{
  const from=next;
  while(next<sorted.length&&sorted[next].onsetAudioSeconds<to)next++;
  if(next>from)scheduleBatch(sorted.slice(from,next));
 };
 if(!chunked||typeof ctx.suspend!=='function'){until(Infinity);return;}
 until(CHUNK+LEAD);
 const end=ctx.length/ctx.sampleRate;
 const arm=k=>{
  const t=k*CHUNK;
  if(next>=sorted.length||t>=end)return;
  ctx.suspend(t).then(async()=>{
   try{if(!errors.length){until(t+CHUNK+LEAD);await ready();arm(k+1);}}catch(e){errors.push(e);}
   return ctx.resume();
  },e=>errors.push(e));
 };
 arm(1);
}

// Exports are scheduled upfront for now: chunked rendering is about 11x faster on dense songs but
// intermittently renders one note differently from an upfront render (XenSound 0.3.0, known issue in
// docs/STATUS.md). Upfront is correct, only slow on dense songs. chunked:true opts in (tests).
export async function renderSong(project,doc,volume,takes=[],trackMix,{chunked=false}={}){
 const end=Math.max(projectDuration(project),takeEnd(takes)),rate=48000;
 if(!end)throw Error('Draw a note or curve before exporting.');
 if(end>300||project.events.length>4096)throw Error('WAV export supports up to 5 minutes and 4096 notes per render.');
 const ctx=new OfflineAudioContext(2,Math.ceil((end+(doc.sound?32:1))*rate),rate);
 const errors=[];
 const audio=createXenAudioEngine({createContext:()=>offlineAdapter(ctx),onError:e=>errors.push(e),maxVoices:4096,budget:100000});
 let run;
 try{
  audio.setMasterVolume(volume);
  await audio.prepare();
  const events=toAudioEvents(project);
  run=await soundPlayback(audio,()=>doc,undefined,trackMix)(events,{project,fromSeconds:0,musicalEnd:end,isCurrent:()=>true});
  const groupId='export',options={groupId,revision:audio.groupRevision(groupId)};
  const schedule=batch=>{
   const tokens=run?run.schedule(batch,options):audio.scheduleFrequencyVoices(batch,options);
   if(tokens.length!==batch.length)throw Error('The mix exceeded the offline voice budget.');
  };
  const ready=()=>audio.processorsReady?.();
  scheduleInWindows(ctx,run?run.events:events,schedule,errors,{chunked,ready});
  if(takes.length)playTakes(audio.getMixInput(),takes,run?.latencySeconds??0,0,trackMix);
  await ready();
  const pcm=await ctx.startRendering();
  if(errors.length)throw errors[0];
  // Trim the mixer latency and the output stage's look-ahead so the file starts at audio time 0.
  const outputStage=audio.getStatus().outputStageLatencyMs/1000;
  const start=Math.round(((run?.latencySeconds??0)+outputStage)*rate),stop=start+Math.ceil((end+(run?.tailSeconds??0.06))*rate);
  if(stop>pcm.length)throw Error('Mixer latency exceeds the export buffer.');
  return stereoWav(pcm,start,stop);
 }finally{
  run?.dispose({fade:false});
  await audio.dispose();
 }
}
