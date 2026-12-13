// Pure/headless project document codec. No UI or recovery IO.
// The only authoritative music is the native contour project.
import * as math from '../../packages/xen-math/index.mjs';
import {createPitchContourProject,validatePitchDependencyProject,
 isPitchAnchoredContour,reconstructPitchContour,createSecondsEvent,createBeatEvent,
 encodePitchContext} from '../../packages/xen-music/index.mjs';
import {strictParseJSON,checkedJSON,reject,at} from '../../packages/xen-music/strict-json.mjs';
import {validateDocumentRhythm} from './rhythm-document.mjs';
import {PITCH_WORKSTATION_FORMAT,PITCH_MUSIC_FORMAT,withParsedPitchWorkstationEnvelope} from './pitch-envelope.mjs';
import {validateSound,isEmptySound} from './sound-document.mjs';
import {validateGuides} from './guides-document.mjs';
import {validateTracks} from './tracks-document.mjs';

export const PROJECT_FILE_FORMAT=PITCH_WORKSTATION_FORMAT;
const docs=new WeakSet();
const freeze=Object.freeze;
export function assertPitchDocument(d){if(!docs.has(d))reject('TYPE','$','expected validated pitch document.');return d;}
/** The persistent ID of every event, in project order. */
export function projectEventIds(project){return project.events.map(e=>isPitchAnchoredContour(e)||e.anchor==='beats'?e.id:e.event.id);}
const validatedSounds=new WeakSet();
/** Validate a sound section against a project's events (canonical frozen form; empty -> null). */
export function checkDocumentSound(sound,project){
 if(sound===null||sound===undefined)return null;
 if(validatedSounds.has(sound)){
  // Already canonical: only the event-ID invariant can have changed (proposal §3.2).
  const live=new Set(projectEventIds(project));
  for(const id of Object.keys(sound.events))if(!live.has(id))reject('REFERENCE','$.sound.events.'+id,'no event with this id.');
 }else{sound=validateSound(JSON.parse(JSON.stringify(sound)),projectEventIds(project));validatedSounds.add(sound);}
 return isEmptySound(sound)?null:sound;
}
export function createPitchDocument({project,rhythm=null,sound=null,guides=null,tracks=null}={}){
 at('$.music',()=>validatePitchDependencyProject(project));
 const r=at('$.rhythm',()=>validateDocumentRhythm(rhythm));
 if(r!==null&&project.tempoMap===null)reject('DEPENDENCY','$.rhythm','rhythm requires tempo map.');
 // Guides are display-only and reference ids loosely (stale styles are harmless).
 const result=freeze({project,rhythm:r,sound:checkDocumentSound(sound,project),guides:validateGuides(guides),tracks:at('$.tracks',()=>validateTracks(tracks,projectEventIds(project)))});
 docs.add(result);return result;
}
function anchorWire(a){
 return a.kind==='interval'?{kind:'interval',rootId:a.rootId,interval:math.intervalValueKey(a.interval)}:
 {kind:'degree',referenceId:a.position.referenceId,memberId:a.position.memberId,periodIndex:String(a.position.periodIndex)};
}
function wireEvent(e){
 const bound=isPitchAnchoredContour(e),n=bound||e.anchor==='beats'?e:e.event;
 const time=e.anchor==='seconds'?{kind:'seconds',start:n.start,duration:n.duration}:
  {kind:'beats',startBeat:n.startBeat,durationBeats:n.durationBeats};
 const offset=e.anchor==='seconds'?'offsetSeconds':'offsetBeats';
 const pitch=bound?{kind:'anchored',anchor:anchorWire(n.pitchAnchor),knotIndex:n.knotIndex,displacementCents:n.displacementCents,
  knots:n.offsets.map(k=>({[offset]:k[offset],cents:k.cents}))}:
  {kind:'absolute',knots:n.pitchCurve.map(k=>({[offset]:k[offset],pitch:k.pitch}))};
 return {id:n.id,time,amplitude:n.amplitude,pitch};
}
function nativeEvent(w,identity,context,path){
 const t=w.time,q=w.pitch,seconds=t.kind==='seconds',timing=seconds?{start:t.start,duration:t.duration}:{startBeat:t.startBeat,durationBeats:t.durationBeats};
 const base={id:w.id,amplitude:w.amplitude,...timing};
 if(q.kind==='anchored')return at(path,()=>reconstructPitchContour({anchor:t.kind,...base,pitchAnchor:identity,knotIndex:q.knotIndex,displacementCents:q.displacementCents,offsets:q.knots},context));
 return at(path,()=>seconds?createSecondsEvent({...base,pitchCurve:q.knots}):createBeatEvent({anchor:'beats',...base,pitchCurve:q.knots}));
}
export function decodePitchDocument(input){
 return withParsedPitchWorkstationEnvelope(strictParseJSON(input),(wire,context,identities)=>{
  const events=wire.music.events.map((w,i)=>nativeEvent(w,identities[i],context,'$.music.events['+i+']'));
  const project=at('$.music',()=>createPitchContourProject({context,tempoMap:wire.music.tempoMap,events}));
  return createPitchDocument({project,rhythm:wire.rhythm,sound:Object.hasOwn(wire,'sound')?wire.sound:null,guides:Object.hasOwn(wire,'guides')?wire.guides:null,tracks:Object.hasOwn(wire,'tracks')?wire.tracks:null});
 });
}
export function encodePitchDocument(doc){
 const d=assertPitchDocument(doc),p=d.project;
 const wire={format:PROJECT_FILE_FORMAT,pitchContext:JSON.parse(encodePitchContext(p.context)),music:{format:PITCH_MUSIC_FORMAT,tempoMap:p.tempoMap,events:p.events.map(wireEvent)},rhythm:d.rhythm};
 // Sound is written only when present, so a project without sound is byte-identical to before (D-035 Q1).
 if(d.sound!==null)wire.sound=d.sound;
 // Guides likewise: written only when they differ from the defaults.
 if(d.guides!==null)wire.guides=d.guides;
 // Tracks likewise: only when there is more than one track or a track default.
 if(d.tracks!==null)wire.tracks=d.tracks;
 const text=checkedJSON(wire);
 // Validate that our encoder emits a complete playable document within the
 // same budgets as the decoder. Native numeric/identity values are not inferred.
 decodePitchDocument(text);
 return text;
}
