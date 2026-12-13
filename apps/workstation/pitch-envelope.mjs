// Headless validation of the project file envelope. Never returns a playable document
// or brands raw native events; pitch-document.mjs builds the document.
import * as m from '../../packages/xen-math/index.mjs';
import {PERSISTENCE_LIMITS,record,array,string,number,integer,bigintString,rationalString,identity,strictParseJSON,at,reject} from '../../packages/xen-music/strict-json.mjs';
import {withDecodedPitchContextWire} from '../../packages/xen-music/pitch-context-codec.mjs';
export const PITCH_WORKSTATION_FORMAT='xen-workstation-project-v1',PITCH_MUSIC_FORMAT='xen-music-contour-v1';
function freezeTree(x){if(x&&typeof x==='object'){for(const v of Object.values(x))freezeTree(v);Object.freeze(x);}return x;}
const rat=rationalString;
function checkTempo(t,path){
 if(t===null)return;
 record(t,['format','startSeconds','points'],[],path);
 if(t.format!=='xen-tempo-map-v1')reject('VERSION',path+'.format','unsupported tempo version.');
 rat(t.startSeconds,path+'.startSeconds');
 array(t.points,4096,path+'.points',1).forEach((x,i)=>{
  const p=path+'.points['+i+']';record(x,['beat','bpm','interpolation'],[],p);
  rat(x.beat,p+'.beat');rat(x.bpm,p+'.bpm');
  const [n,d]=x.bpm.split('/').map(BigInt);
  if(n*1000n<d||n>d*1000000n)reject('NUMBER',p+'.bpm','tempo outside supported numerical BPM range.');
  if(!['step','linear-bpm','linear-period'].includes(x.interpolation))reject('KIND',p+'.interpolation','unknown interpolation.');
 });
}
function checkGrid(g,path){
 record(g,['format','period','origin','levels'],[],path);
 if(g.format!=='xen-rhythm-reference-v1')reject('VERSION',path+'.format','unknown grid version.');
 rat(g.period,path+'.period');rat(g.origin,path+'.origin');
 array(g.levels,32,path+'.levels').forEach((l,i)=>{
  const p=path+'.levels['+i+']';record(l,['id','role','parentId','steps','accents'],[],p);
  identity(l.id,p+'.id');if(l.parentId!==null)identity(l.parentId,p+'.parentId');
  if(!['meter','group','pulse','subdivision'].includes(l.role))reject('KIND',p+'.role','unknown level role.');
  array(l.steps,256,p+'.steps',1).forEach((x,j)=>rat(x,p+'.steps['+j+']'));
  if(l.accents!==null)array(l.accents,256,p+'.accents',1).forEach((x,j)=>rat(x,p+'.accents['+j+']'));
 });
}
function checkRhythm(r,path){
 if(r===null)return;
 record(r,['format','grids'],[],path);
 if(r.format!=='xen-rhythm-collection-v1')reject('VERSION',path+'.format','unknown rhythm version.');
 array(r.grids,32,path+'.grids').forEach((x,i)=>{const p=path+'.grids['+i+']';record(x,['id','grid'],[],p);identity(x.id,p+'.id');checkGrid(x.grid,p+'.grid');});
}
function checkMusic(music,context,read){
 const path='$.music';record(music,['format','tempoMap','events'],[],path);
 if(music.format!==PITCH_MUSIC_FORMAT)reject('VERSION',path+'.format','unknown native music version.');
 checkTempo(music.tempoMap,path+'.tempoMap');
 let count=0;const ids=new Set(),identities=[];
 array(music.events,16384,path+'.events').forEach((e,i)=>{
  const p=path+'.events['+i+']';record(e,['id','time','amplitude','pitch'],[],p);
  string(e.id,PERSISTENCE_LIMITS.eventIdBytes,p+'.id');
  if(!e.id.trim()||new TextEncoder().encode(e.id).length>PERSISTENCE_LIMITS.eventIdBytes||ids.has(e.id))reject('ID',p+'.id','empty, oversized or duplicate event ID.');
  ids.add(e.id);const amp=number(e.amplitude,p+'.amplitude');if(amp<0||amp>1)reject('NUMBER',p+'.amplitude','amplitude outside [0,1].');
  const t=e.time,tp=p+'.time';let offset,coord;
  if(t?.kind==='seconds'){record(t,['kind','start','duration'],[],tp);number(t.start,tp+'.start');number(t.duration,tp+'.duration');offset='offsetSeconds';coord=number;}
  else if(t?.kind==='beats'){record(t,['kind','startBeat','durationBeats'],[],tp);rat(t.startBeat,tp+'.startBeat');rat(t.durationBeats,tp+'.durationBeats');if(music.tempoMap===null)reject('DEPENDENCY',tp,'beat event requires tempo map.');offset='offsetBeats';coord=rat;}
  else reject('KIND',tp,'unknown temporal anchor.');
  const q=e.pitch,qp=p+'.pitch';let value,anchor=null;
  if(q?.kind==='absolute'){record(q,['kind','knots'],[],qp);value='pitch';}
  else if(q?.kind==='anchored'){
   record(q,['kind','anchor','knotIndex','displacementCents','knots'],[],qp);value='cents';
   number(q.displacementCents,qp+'.displacementCents');
   const a=q.anchor,ap=qp+'.anchor';
   if(a?.kind==='interval'){record(a,['kind','rootId','interval'],[],ap);anchor=m.intervalPitchIdentity(identity(a.rootId,ap+'.rootId'),read(a.interval,ap+'.interval'));}
   else if(a?.kind==='degree'){record(a,['kind','referenceId','memberId','periodIndex'],[],ap);anchor=m.degreePitchIdentity({referenceId:identity(a.referenceId,ap+'.referenceId'),memberId:identity(a.memberId,ap+'.memberId'),periodIndex:bigintString(a.periodIndex,21,ap+'.periodIndex')});}
   else reject('KIND',ap,'unknown symbolic anchor.');
   if(context===null)reject('DEPENDENCY',ap,'anchor requires pitch context.');
   // Resolve symbolic dependency with existing guard; no contour realization here.
   at(ap,()=>m.resolveMusicalPitch(context,anchor));
  }else reject('KIND',qp,'unknown pitch anchor.');
  const knots=array(q.knots,value==='cents'?4096:16384,qp+'.knots',1);
  if((count+=knots.length)>250000)reject('LIMIT',qp+'.knots','aggregate native point limit exceeded.');
  knots.forEach((k,j)=>{const kp=qp+'.knots['+j+']';record(k,[offset,value],[],kp);coord(k[offset],kp+'.'+offset);number(k[value],kp+'.'+value);});
  if(value==='cents'&&knots[integer(q.knotIndex,0,knots.length-1,qp+'.knotIndex')].cents!==0)reject('ANCHOR',qp+'.knotIndex','selected anchor knot must have zero offset.');
  identities.push(anchor);
 });
 return Object.freeze(identities);
}
export function withPitchWorkstationEnvelope(input,operation){return withParsedPitchWorkstationEnvelope(strictParseJSON(input),operation);}
export function withParsedPitchWorkstationEnvelope(raw,operation){
 record(raw,['format','pitchContext','music','rhythm'],['sound','guides','tracks'],'$');   // sound (D-035 Q1), guides (display styles) and tracks (note groups with defaults): optional sidecars, validated by the document codec
 if(raw.format!==PITCH_WORKSTATION_FORMAT)reject('VERSION','$.format','unsupported project file format.');
 return withDecodedPitchContextWire(raw.pitchContext,(context,read)=>m.withRationalDocumentBudget(()=>{
  const identities=checkMusic(raw.music,context,read);checkRhythm(raw.rhythm,'$.rhythm');
  if(raw.rhythm!==null&&raw.music.tempoMap===null)reject('DEPENDENCY','$.rhythm','rhythm requires tempo map.');
  return operation(freezeTree(raw),context,identities);
 }));
}

export function inspectPitchWorkstationEnvelope(input){return withPitchWorkstationEnvelope(input,(wire,context)=>Object.freeze({format:PITCH_WORKSTATION_FORMAT,context,wire,nativeValidationPending:true}));}
