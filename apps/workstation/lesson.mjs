// Only an embedded, same-origin lesson can opt into the lesson adapter.
import {hzToPitch,pitchToHz} from '../../packages/xen-math/index.mjs';
import {createPitchContourProject,createBeatEvent} from '../../packages/xen-music/index.mjs';
import {createPitchDocument,decodePitchDocument} from './pitch-document.mjs';
import {planMetre} from './rhythm-rail-model.mjs';
import {planRail} from './tuning-rail-model.mjs';
import {readTracks,trackOf} from './tracks-document.mjs';

export function lessonKey(id,frame){
 return frame && ['ji-melody','ji-chord','ji-lab'].includes(id) ? id : null;
}


export function lessonDocument(id,{tuning,tempo,notes=[],saved}){
 if(saved)return decodePitchDocument(saved);
 const context=planRail(null,{rootHz:tuning.referenceHz,period:tuning.equave,
  tuning:{family:'just',ratios:tuning.scale.filter(text=>!text.endsWith('c')).join(' ')},scale:null}).context;
 const {rhythm,tempoMap}=planMetre({project:{tempoMap:null},rhythm:null},'4/4','2',String(tempo)).command;
 const second=[],events=notes.map((note,index)=>{
  const eventId='lab-'+index;
  if(note.chord)second.push(eventId);
  return createBeatEvent({id:eventId,anchor:'beats',startBeat:note.startBeat,durationBeats:note.durationBeats,
   amplitude:note.velocity/1000,pitchCurve:[{offsetBeats:'0/1',pitch:hzToPitch(note.hz)}]});
 });
 const defaults={tuning:'tuning',rhythm:'main'};
 const tracks=[{id:'t1',name:id==='ji-chord'?'Chords':'Melody',...defaults}];
 if(id==='ji-lab')tracks.push({id:'t2',name:'Chords',events:second,...defaults});
 return createPitchDocument({project:createPitchContourProject({context,tempoMap,events}),rhythm,tracks});
}

// Only the exercise track counts. Extra parts stay in the saved project.
export function lessonNotes({value,realized}){
 const tracks=readTracks(value.tracks);
 return realized.events.filter(e=>trackOf(tracks,e.id)===tracks[0]).map(e=>({
  start:e.start,duration:e.duration,hz:pitchToHz(e.pitchCurve[0].pitch)
 }));
}
