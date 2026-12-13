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

export async function renderSong(project,doc,volume,takes=[],trackMix){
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
  const tokens=run?run.schedule(run.events,options):audio.scheduleFrequencyVoices(events,options);
  if(tokens.length!==events.length)throw Error('The mix exceeded the offline voice budget.');
  if(takes.length)playTakes(audio.getMixInput(),takes,run?.latencySeconds??0,0,trackMix);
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
