// One-time import of IntroToXen's older "xen-project" v1 files (saved by the classic
// studio). They open as a XenStudio document; saving writes xen-workstation-project-v1.
import {hzToPitch} from '../../packages/xen-math/index.mjs';
import {createPitchContourProject,createBeatEvent} from '../../packages/xen-music/index.mjs';
import {createPitchDocument,encodePitchDocument} from './pitch-document.mjs';
import {planMetre} from './rhythm-rail-model.mjs';
import {planRail} from './tuning-rail-model.mjs';

const fail=message=>{throw new Error('Older lesson project: '+message);};
function ratio(text){
 const cents=/^(-?\d+(?:\.\d+)?)c$/.exec(text);
 if(cents)return 2**(Number(cents[1])/1200);
 const exact=/^(\d+)\/(\d+)$/.exec(text);
 const value=exact?Number(exact[1])/Number(exact[2]):NaN;
 return value>0&&Number.isFinite(value)?value:fail('unreadable interval "'+text+'".');
}
function frequency(tuning,pitch){
 if(pitch?.interval!==undefined)return tuning.referenceHz*ratio(String(pitch.interval));
 const step=tuning.scale[pitch?.degree];
 if(step===undefined||!Number.isInteger(pitch.equaveOffset))fail('a note names a degree outside its scale.');
 return tuning.referenceHz*ratio(step)*ratio(tuning.equave)**pitch.equaveOffset;
}

/** The parsed file if it is a xen-project, otherwise null. */
export function asXenProject(bytes){
 let value;
 try{value=JSON.parse(new TextDecoder().decode(bytes));}catch{return null;}
 return value?.format==='xen-project'?value:null;
}

/** Returns {text, muted}: the converted project file and the names of tracks that were muted. */
export function convertXenProject(source){
 if(source.version!==1)fail('unsupported version '+source.version+'.');
 const {tuning,tracks:from,notes,meter,ppq,tempo,lengthTick}=source;
 if(!Array.isArray(tuning?.scale)||!Array.isArray(from)||!Array.isArray(notes)||!(ppq>0))fail('the file is incomplete.');
 const context=planRail(null,{rootHz:tuning.referenceHz,period:tuning.equave,
  tuning:{family:'just',ratios:tuning.scale.filter(text=>!text.endsWith('c')).join(' ')},scale:null}).context;
 const {rhythm,tempoMap}=planMetre({project:{tempoMap:null},rhythm:null},meter.numerator+'/'+meter.denominator,'2',String(tempo)).command;
 const events=[],tracks=[],muted=[];
 // Melody first: XenStudio's first track is the one a lesson checks.
 for(const kind of ['melody','chords','drone']){
  for(const track of from.filter(t=>t.kind===kind)){
   const own=notes.filter(n=>n.trackId===track.id).map(n=>({hz:frequency(tuning,n.pitch),start:n.startTick,length:n.durationTick,velocity:n.velocity}));
   if(kind==='drone'&&track.drone?.on)own.push({hz:frequency(tuning,track.drone.pitch),start:0,length:lengthTick,velocity:64});
   if(!own.length)continue;
   if(track.mute)muted.push(track.name);
   const ids=own.map(note=>{
    const id='xp-'+events.length;
    events.push(createBeatEvent({id,anchor:'beats',startBeat:note.start+'/'+ppq,durationBeats:note.length+'/'+ppq,
     amplitude:note.velocity*track.level/1000,pitchCurve:[{offsetBeats:'0/1',pitch:hzToPitch(note.hz)}]}));
    return id;
   });
   tracks.push({id:'t'+(tracks.length+1),name:track.name,tuning:'tuning',rhythm:'main',...(tracks.length?{events:ids}:{})});
  }
 }
 const document=createPitchDocument({project:createPitchContourProject({context,tempoMap,events}),rhythm,tracks:tracks.length?tracks:null});
 return {text:encodePitchDocument(document),muted};
}
