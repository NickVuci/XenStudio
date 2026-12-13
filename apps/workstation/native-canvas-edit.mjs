// Native-domain commands. Canvas projections are never edit inputs.
import {trackOf} from './tracks-document.mjs';
import {trackCollection} from './tonal-reference.mjs';
import * as math from '../../packages/xen-math/index.mjs';
import * as music from '../../packages/xen-music/index.mjs';
import * as rhythm from '../../packages/xen-rhythm/index.mjs';
import {rationalString,record,string,PERSISTENCE_LIMITS} from '../../packages/xen-music/strict-json.mjs';
import {createPitchDocument,assertPitchDocument,projectEventIds} from './pitch-document.mjs';
import {carrySound} from './sound-document.mjs';
import {validateGuides} from './guides-document.mjs';
import {asReferenceCollection,validateDocumentRhythm} from './rhythm-document.mjs';
import {MIN_PITCH,MAX_PITCH} from './pitch-range.mjs';
const freeze=Object.freeze, bound=music.isPitchAnchoredContour;
export function nativeEventId(e){return bound(e)||e.anchor==='beats'?e.id:e.event.id;}
const native=e=>bound(e)||e.anchor==='beats'?e:e.event;
const points=e=>bound(e)?e.offsets:native(e).pitchCurve;
const zero='0/1',EPS=1e-8;
function fail(message){throw new RangeError('Native edit: '+message);}
function finite(x){if(typeof x!=='number'||!Number.isFinite(x))fail('expected finite number.');return x===0?0:x;}
const beat=x=>rationalString(x,'$.beat');
const rat=x=>{const [n,d]=beat(x).split('/').map(BigInt);return math.BigRational.from(n,d);};
const canonical=x=>beat(x.toFractionString());
function checkedAdd(a,b){
 const n=finite(a+b);
 if(b!==0&&(n===a||Math.abs(n-a-b)>Math.max(Number.MIN_VALUE,Math.max(Math.abs(a),Math.abs(n),Math.abs(b))*Number.EPSILON*4)))fail('seconds shift loses precision.');
 return n;
}
function secondsScale(x,oldDuration,newDuration){
 if(x===0)return 0;if(x===oldDuration)return newDuration;
 const result=finite((x/oldDuration)*newDuration);
 if(result<=0||result>=newDuration)fail('seconds resize collapses native knot.');
 return result;
}
function select(p,ids){
 if(!Array.isArray(ids)||!ids.length||ids.length>music.MAX_EVENTS||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'))fail('select unique event IDs.');
 const set=new Set(ids),events=p.events.filter(e=>set.has(nativeEventId(e)));
 if(events.length!==ids.length)fail('unknown selected event.');
 return {set,events};
}
function replaceNative(e,context,{start,duration,amplitude,curve}={}){
 const n=native(e),seconds=e.anchor==='seconds',s=seconds?'start':'startBeat',d=seconds?'duration':'durationBeats';
 const nextStart=start??n[s],nextDuration=duration??n[d],nextAmp=amplitude??n.amplitude,ks=curve??points(e);
 if(nextStart===n[s]&&nextDuration===n[d]&&nextAmp===n.amplitude&&ks===points(e))return e;
 if(bound(e))return music.reconstructPitchContour({...e,[s]:nextStart,[d]:nextDuration,amplitude:nextAmp,offsets:ks},context);
 const spec={...n,[s]:nextStart,[d]:nextDuration,amplitude:nextAmp,pitchCurve:ks};
 return seconds?music.createSecondsEvent(spec):music.createBeatEvent(spec);
}
function checkNativeTimes(e){
 if(e.anchor==='beats'){const n=native(e);beat(n.startBeat);beat(n.durationBeats);for(const k of points(e))beat(k.offsetBeats);}
}
function finish(doc,events,{tempoMap=doc.project.tempoMap,rhythmGrid=doc.rhythm,resized=null}={}){
 const p=doc.project;
 if(events.length===p.events.length&&events.every((e,i)=>e===p.events[i])&&tempoMap===p.tempoMap&&rhythmGrid===doc.rhythm)return doc;
 const original=new Set(p.events);
 for(const e of events)if(!original.has(e))checkNativeTimes(e);
 const project=events.length===p.events.length&&events.every((e,i)=>e===p.events[i])&&tempoMap===p.tempoMap?p:music.createPitchContourProject({context:p.context,tempoMap,events});
 // Sound follows its events in the same transaction (B.05.8b, proposal §3.2).
 return createPitchDocument({project,rhythm:rhythmGrid,sound:carrySound(doc.sound,projectEventIds(project),{resized}),guides:doc.guides,tracks:doc.tracks});
}
function selectedTransform(doc,ids,fn,options){const {set}=select(doc.project,ids);return finish(doc,doc.project.events.map(e=>set.has(nativeEventId(e))?fn(e):e),options);}
function transformTime(e,c,start,duration){
 const n=native(e),seconds=e.anchor==='seconds',oldDuration=seconds?n.duration:n.durationBeats;
 if(duration===oldDuration)return replaceNative(e,c,{start});
 const factor=seconds?null:rat(duration).div(rat(oldDuration));
 if(seconds&&duration<=0||!seconds&&rat(duration).num<=0n)fail('resize requires positive duration.');
 const curve=points(e).map(k=>seconds?{...k,offsetSeconds:secondsScale(k.offsetSeconds,oldDuration,duration)}:{...k,offsetBeats:canonical(rat(k.offsetBeats).mul(factor))});
 return replaceNative(e,c,{start,duration,curve});
}
function move(doc,ids,time){
 const p=doc.project,{events}=select(p,ids);
 if(time===undefined)return doc;
 record(time,['domain','delta'],[],'$.time');
 if(!['seconds','beats'].includes(time.domain)||events.some(e=>e.anchor!==time.domain))fail('move same temporal-anchor groups separately.');
 const d=time.domain==='seconds'?finite(time.delta):beat(time.delta);
 if(d===0||d===zero)return doc;
 return selectedTransform(doc,ids,e=>replaceNative(e,p.context,{start:e.anchor==='seconds'?checkedAdd(native(e).start,d):canonical(rat(native(e).startBeat).add(rat(d)))}));
}
// The anchored-project onset planner is used ONLY to calculate timing. Never copy its
// absolute pitch curves over symbolic events.
function rhythmicMove(doc,ids,op,settings){
 const p=doc.project,{events}=select(p,ids);
 if(op.snap!==undefined&&typeof op.snap!=='boolean'||op.tie!==undefined&&!['earlier','later'].includes(op.tie))fail('invalid onset edit policy.');
 if(op.targetSeconds!==undefined&&finite(op.targetSeconds)<0)fail('negative target seconds.');
 if(op.snap===false&&op.targetSeconds!==undefined&&events.every(e=>e.anchor===events[0].anchor)){
  const earliest=Math.min(...music.realizePitchContourProject(p).events.filter(e=>ids.includes(e.id)).map(e=>e.start));
  if(op.targetSeconds===earliest)return {document:doc,details:freeze({guide:null})};
 }
 if(op.snap===false&&!doc.rhythm){
  if(op.targetSeconds===undefined)fail('unsnapped onset requires target.');
  const target=finite(op.targetSeconds),domain=events[0].anchor;
  if(events.some(e=>e.anchor!==domain))fail('move same temporal-anchor groups separately.');
  let delta;
  if(domain==='seconds')delta=target-Math.min(...events.map(e=>native(e).start));
  else{
   if(!p.tempoMap)fail('beat movement requires tempo.');
   const first=events.reduce((a,e)=>rhythm.compareBeats(native(e).startBeat,a)<0?native(e).startBeat:a,native(events[0]).startBeat);
   delta=canonical(rat(rhythm.inverseProjectedBeat(p.tempoMap,target)).sub(rat(first)));
  }
  return {document:move(doc,ids,{domain,delta}),details:freeze({guide:null})};
 }
 if(!p.tempoMap||!doc.rhythm)fail('rhythmic move requires tempo and reference.');
 const absolute=music.createAnchoredProject({tempoMap:p.tempoMap,events:events.map(e=>music.realizeNativePitchContour(e,p.context))});
 const plan=music.planCollectionOnsetEdit(absolute,ids,asReferenceCollection(doc.rhythm),{selection:settings.rhythmTargets,tie:op.tie??'earlier',snap:op.snap??true,...(op.targetSeconds===undefined?{}:{targetSeconds:finite(op.targetSeconds)})});
 const byId=new Map(plan.project.events.map(e=>[nativeEventId(e),native(e)]));
 const result=selectedTransform(doc,ids,e=>{
  const n=byId.get(nativeEventId(e));
  return replaceNative(e,p.context,{start:e.anchor==='seconds'?n.start:n.startBeat});
 });
 // Verify the numerical seconds planner has not silently changed a shared shift.
 if(events[0].anchor==='seconds'){
  const before=events.map(e=>native(e).start),after=events.map(e=>byId.get(nativeEventId(e)).start),delta=after[0]-before[0];
  for(let i=0;i<before.length;i++)if(delta!==0&&after[i]===before[i]||Math.abs(after[i]-before[i]-delta)>Math.max(Number.MIN_VALUE,Math.max(Math.abs(before[i]),Math.abs(after[i]),Math.abs(delta))*Number.EPSILON*4))fail('rhythmic move loses common seconds displacement.');
 }
 return {document:result,details:freeze({guide:plan.guide})};
}
function resize(doc,op){
 const p=doc.project,{events:[e]}=select(p,[op.id]),n=native(e),seconds=e.anchor==='seconds';
 if(!['left','right'].includes(op.side))fail('unknown resize side.');
 const edge=seconds?finite(op.edge):beat(op.edge),start=seconds?n.start:n.startBeat,duration=seconds?n.duration:n.durationBeats;
 const end=seconds?finite(start+duration):canonical(rat(start).add(rat(duration)));
 if(edge===(op.side==='left'?start:end))return doc;
 const nextStart=op.side==='left'?edge:start;
 const nextDuration=seconds?finite((op.side==='left'?end:edge)-nextStart):canonical(rat(op.side==='left'?end:edge).sub(rat(nextStart)));
 if(seconds&&nextStart+nextDuration!==(op.side==='left'?end:edge))fail('resize cannot preserve requested seconds edge.');
 let resized=null;
 if(doc.sound?.events[op.id]?.expression){
  // Event-time expression follows D-030: measured in realized seconds (beat events through the tempo map).
  const after=selectedTransform(doc,[op.id],e=>transformTime(e,p.context,nextStart,nextDuration));
  const seconds=d=>music.realizePitchContourProject(d.project).events.find(x=>x.id===op.id).duration;
  resized={id:op.id,side:op.side,oldSeconds:seconds(doc),newSeconds:seconds(after)};
 }
 return selectedTransform(doc,[op.id],e=>transformTime(e,p.context,nextStart,nextDuration),{resized});
}
function setEvent(doc,op){
 const p=doc.project;
 return selectedTransform(doc,[op.id],e=>{
  const n=native(e),seconds=e.anchor==='seconds',read=seconds?finite:beat;
  const start=op.start===undefined?(seconds?n.start:n.startBeat):read(op.start);
  const duration=op.duration===undefined?(seconds?n.duration:n.durationBeats):read(op.duration);
  let next=transformTime(e,p.context,start,duration);
  if(op.amplitude!==undefined)next=replaceNative(next,p.context,{amplitude:finite(op.amplitude)});
  if(op.firstPitch!==undefined){
   const before=native(music.realizeNativePitchContour(next,p.context)).pitchCurve[0].pitch;
   next=music.translatePitchContour(next,p.context,finite(op.firstPitch)-before);
  }
  return next;
 });
}
export function stableGroups(guide,context){
 const byKey=new Map(),bindings=new Map(context.bindings.map(b=>[b.referenceId,b.rootId]));
 for(const member of guide.members){
  const rootId=bindings.get(member.referenceId),key=rootId+':'+math.intervalValueKey(member.interval);
  if(!byKey.has(key))byKey.set(key,{rootId,interval:member.interval,members:[]});
  byKey.get(key).members.push(member);
 }
 const exactGroups=freeze([...byKey.values()].map(g=>freeze({...g,members:freeze(g.members)})));
 return freeze({...guide,exactGroups,coincidence:guide.members.length===1?'single':exactGroups.length===1?'exact':'numeric'});
}

export function snapGuide(doc,settings,target,min=MIN_PITCH,max=MAX_PITCH){
 if(settings.snapSource==='off')fail('pitch snapping is off.');
 if(!doc.project.context)fail('no tonal references.');
 const guide=math.snapPitchReference(trackCollection(doc.project.context.collection,settings.trackRootHz),target,{selection:settings.pitchTargets,minPitch:min,maxPitch:max,tie:'higher'});
 if(!guide)fail('no eligible pitch guide.');
 return stableGroups(guide,doc.project.context);
}
function quantize(doc,settings,op){
 const p=doc.project,{events}=select(p,op.ids);
 record(op.anchor,['eventId','knotIndex'],[],'$.anchor');
 const absolute=events.map(e=>native(music.realizeNativePitchContour(e,p.context)));
 const chosen=absolute.find(e=>e.id===op.anchor.eventId)?.pitchCurve[op.anchor.knotIndex];
 if(!Number.isSafeInteger(op.anchor.knotIndex)||op.anchor.knotIndex<0||!chosen)fail('explicit native knot required.');
 let low=Infinity,high=-Infinity;
 for(const e of absolute)for(const k of e.pitchCurve){low=Math.min(low,k.pitch);high=Math.max(high,k.pitch);}
 const guide=snapGuide(doc,settings,finite(op.targetPitch??chosen.pitch),Math.max(MIN_PITCH,chosen.pitch+MIN_PITCH-low),Math.min(MAX_PITCH,chosen.pitch+MAX_PITCH-high));
 const delta=guide.pitch-chosen.pitch;
 const document=selectedTransform(doc,op.ids,e=>music.translatePitchContour(e,p.context,delta));
 const selected=document.project.events.find(e=>nativeEventId(e)===op.anchor.eventId);
 const got=native(music.realizeNativePitchContour(selected,p.context)).pitchCurve[op.anchor.knotIndex].pitch;
 if(Math.abs(got-guide.pitch)>EPS)fail('snap target loses numerical precision.');
 return {document,details:freeze({guide,deltaCents:delta})};
}
function draw(doc,settings,op){
 const p=doc.project;
 // Explicit native input with no symbolic fields. A branded bound event is
 // rejected, as are structural attempts to insert a bound spec.
 if(bound(op.event))fail('new events are absolute; bind explicitly.');
 if(op.event?.anchor==='beats'){
  beat(op.event.startBeat);beat(op.event.durationBeats);
  if(!Array.isArray(op.event.pitchCurve)||op.event.pitchCurve.length>music.MAX_POINTS)fail('invalid native curve.');
  for(const k of op.event.pitchCurve)beat(k.offsetBeats);
 }
 let e=music.validateAnchoredEvent(op.event);
 string(native(e).id,PERSISTENCE_LIMITS.eventIdBytes,'$.event.id');
 if(new TextEncoder().encode(native(e).id).length>PERSISTENCE_LIMITS.eventIdBytes)fail('event ID exceeds persistence limit.');
 if(op.snap===true){
  const n=native(e),curve=n.pitchCurve.map(k=>({...k,pitch:snapGuide(doc,settings,k.pitch).pitch}));
  e=replaceNative(e,p.context,{curve});
 }else if(op.snap!==undefined&&op.snap!==false)fail('invalid drawing snap policy.');
 return finish(doc,[...p.events,e]);
}
function convert(doc,op){
 const p=doc.project;
 if(!['seconds','beats'].includes(op.anchor))fail('unknown temporal anchor.');
 if(op.mode!==undefined&&!['exact','numerical'].includes(op.mode))fail('unknown temporal conversion mode.');
 return selectedTransform(doc,op.ids,e=>{
  if(e.anchor===op.anchor)return e;
  if(!p.tempoMap)fail('temporal conversion requires tempo.');
  // The old converter may insert warp vertices or round original native
  // coordinates. Until selected-knot correspondence is proven, refuse
  // conversions of bound events, even when a particular fixture is affine.
  if(bound(e))fail('bound temporal conversion is not yet verified; detach explicitly or retain native time.');
  return op.anchor==='beats'?music.anchorEventToBeats(e,p.tempoMap,{mode:op.mode??'exact'}):music.anchorEventToSeconds(e,p.tempoMap);
 });
}
function retuneKnots(doc,settings,op){
 const p=doc.project,{events}=select(p,op.ids);
 if(events.some(bound)&&op.detach!==true)fail('shape-changing retune requires explicit detach.');
 if(op.detach!==undefined&&typeof op.detach!=='boolean')fail('invalid detach policy.');
 const cache=new Map();
 return selectedTransform(doc,op.ids,e=>{
  const a=bound(e)?music.detachPitchContour(e,p.context):e;
  const curve=native(a).pitchCurve.map(k=>{
   if(!cache.has(k.pitch)){if(cache.size>=music.PITCH_EDIT_LIMITS.snapQueries)fail('snap query limit exceeded.');cache.set(k.pitch,snapGuide(doc,settings,k.pitch).pitch);}
   return {...k,pitch:cache.get(k.pitch)};
  });
  if(curve.every((k,i)=>k.pitch===points(a)[i].pitch))return a;
  return replaceNative(a,p.context,{curve});
 });
}
// Validated tempo maps and rhythm grids/collections serialize canonically
// (serializeTempoMap/serializeReferenceGrid are JSON of the validated value):
// an identical replacement is a no-op and must not create history.
const sameCanonical=(a,b)=>a===b||(a!==null&&b!==null&&JSON.stringify(a)===JSON.stringify(b));
function boundedTempo(map){
 if(map===null)return null;
 record(map,['format','startSeconds','points'],[],'$.tempoMap');
 beat(map.startSeconds);
 if(!Array.isArray(map.points)||map.points.length>rhythm.MAX_TEMPO_POINTS)fail('tempo point limit exceeded.');
 for(const p of map.points){record(p,['beat','bpm','interpolation'],[],'$.tempoPoint');beat(p.beat);beat(p.bpm);}
 return rhythm.validateTempoMap(map);
}
function boundedRhythm(collection){
 if(collection===null)return null;
 record(collection,['format','grids'],[],'$.rhythmCollection');
 if(collection.format!==rhythm.REFERENCE_COLLECTION_FORMAT)fail('rhythm must be a reference collection.');
 if(!Array.isArray(collection.grids)||collection.grids.length>32)fail('rhythmic collection limit exceeded.');
 for(const e of collection.grids){
  record(e,['id','grid'],[],'$.grid');const g=e.grid;
  record(g,['format','period','origin','levels'],[],'$.rhythmGrid');beat(g.period);beat(g.origin);
  if(!Array.isArray(g.levels)||g.levels.length>32)fail('rhythmic level limit exceeded.');
  for(const l of g.levels){
   record(l,['id','role','parentId','steps','accents'],[],'$.level');
   if(!Array.isArray(l.steps)||l.steps.length>256||l.accents!==null&&(!Array.isArray(l.accents)||l.accents.length>256))fail('rhythmic step limit exceeded.');
   for(const x of l.steps)beat(x);if(l.accents!==null)for(const x of l.accents)beat(x);
  }
 }
 return validateDocumentRhythm(collection);
}
// Clipboard holds an immutable source document so deletion and undo do not
// invalidate copied notes. Only clone selected events, never rendered curves.
function paste(doc,op){
 const source=op.source;
 assertPitchDocument(source);
 const {events,set}=select(source.project,op.ids);
 if(!Array.isArray(op.newIds)||op.newIds.length!==events.length)fail('missing paste ids.');
 const times=music.realizePitchContourProject(source.project).events.filter(e=>set.has(e.id));
 const start=Math.min(...times.map(e=>e.start)),end=Math.max(...times.map(e=>e.start+e.duration));
 const duplicate=op.kind==='duplicate',target=duplicate?end:finite(op.target);
 if(target<0)fail('negative paste position.');
 const beats=events.filter(e=>e.anchor==='beats');
 let beatDelta;
 if(beats.length){
  const map=doc.project.tempoMap;
  if(!map)fail('restore the tempo map before pasting beat notes.');
  const first=beats.reduce((a,e)=>rhythm.compareBeats(e.startBeat,a)<0?e.startBeat:a,beats[0].startBeat);
  const last=beats.map(e=>canonical(rat(e.startBeat).add(rat(e.durationBeats))))
   .reduce((a,b)=>rhythm.compareBeats(a,b)>0?a:b);
  const allBeats=beats.length===events.length;
  const dest=duplicate&&allBeats?last:rhythm.inverseProjectedBeat(map,target);
  const origin=allBeats?first:rhythm.inverseProjectedBeat(source.project.tempoMap,start);
  beatDelta=rat(dest).sub(rat(origin));
 }
 const soundEntries={...doc.sound?.events},addedByTrack=new Map();
 const copies=events.map((e,i)=>{
  const id=op.newIds[i],oldId=nativeEventId(e),n=native(e);
  const entry=source.sound&&Object.hasOwn(source.sound.events,oldId)?source.sound.events[oldId]:null;
  if(entry){
   if(!doc.sound||entry.instrument&&!Object.hasOwn(doc.sound.instruments,entry.instrument))fail('restore the source instrument before pasting.');
   soundEntries[id]=entry;
  }
  if(duplicate&&doc.tracks){
   const owner=trackOf(doc.tracks,oldId).id;
   if(!addedByTrack.has(owner))addedByTrack.set(owner,[]);
   addedByTrack.get(owner).push(id);
  }
  const seconds=e.anchor==='seconds';
  const spec=seconds?{...n,id,start:n.start===start?target:checkedAdd(n.start,target-start)}
   :{...n,id,startBeat:canonical(rat(n.startBeat).add(beatDelta))};
  return bound(e)?music.reconstructPitchContour(spec,doc.project.context)
   :seconds?music.createSecondsEvent(spec):music.createBeatEvent(spec);
 });
 const next=finish(doc,[...doc.project.events,...copies]);
 const tracks=doc.tracks?.map((track,i)=>i&&addedByTrack.has(track.id)
  ?{...track,events:[...(track.events??[]),...addedByTrack.get(track.id)]}:track)??null;
 return createPitchDocument({...next,tracks,sound:doc.sound?{...doc.sound,events:soundEntries}:null});
}
const specs={
 paste:[['kind','source','ids','newIds','target'],[]],
 duplicate:[['kind','source','ids','newIds'],[]],
 draw:[['kind','event'],['snap']],delete:[['kind','ids'],[]],
 move:[['kind','ids'],['time','deltaCents']],resize:[['kind','id','side','edge'],[]],
 'set-event':[['kind','id'],['start','duration','amplitude','firstPitch']],gain:[['kind','ids','amplitude'],[]],bind:[['kind','id','identity'],['knotIndex','mode']],
 reassign:[['kind','id','identity','mode'],[]],detach:[['kind','ids'],[]],transpose:[['kind','ids','interval'],['degreePolicy']],
 'convert-degrees':[['kind','ids','confirmed'],[]],
 'quantize-pitch':[['kind','ids','anchor'],['targetPitch']],
 'retune-knots':[['kind','ids'],['detach']],
 'move-rhythm':[['kind','ids'],['targetSeconds','snap','tie','deltaCents']],
 'convert-time':[['kind','ids','anchor'],['mode']],tempo:[['kind','tempoMap'],[]],
 // B07-D13: optional tempoMap sets tempo and reference together as one edit
 // (first quick metre in a project without a tempo map). Omitted = unchanged.
 // B.07.7: optional guides carries a lane's style and Show/Snap/Click choices
 // with a rename or removal, so the lane and its look stay one edit.
 rhythm:[['kind','rhythm'],['tempoMap','guides']]
};
export function prepareNativeEdit(doc,settings,op){
 assertPitchDocument(doc);
 if(!op||typeof op.kind!=='string'||!Object.hasOwn(specs,op.kind))fail('unknown native command.');
 record(op,...specs[op.kind],'$.command');
 return math.withRationalDocumentBudget(()=>math.withSymbolicDocumentBudget(()=>{
  const p=doc.project;let document,details=null;
  switch(op.kind){
   case 'paste':case 'duplicate':document=paste(doc,op);break;
   case 'draw':document=draw(doc,settings,op);break;
   case 'delete':{const {set}=select(p,op.ids);document=finish(doc,p.events.filter(e=>!set.has(nativeEventId(e))));break;}
   case 'move':{select(p,op.ids);document=move(doc,op.ids,op.time);if(op.deltaCents!==undefined)document=selectedTransform(document,op.ids,e=>music.translatePitchContour(e,p.context,finite(op.deltaCents)));break;}
   case 'resize':document=resize(doc,op);break;
   case 'set-event':document=setEvent(doc,op);break;
   case 'gain':document=selectedTransform(doc,op.ids,e=>replaceNative(e,p.context,{amplitude:finite(op.amplitude)}));break;
   case 'bind':document=selectedTransform(doc,[op.id],e=>music.bindPitchContour(e,p.context,op.identity,{knotIndex:op.knotIndex??0,mode:op.mode??'preserve'}));break;
   case 'reassign':document=selectedTransform(doc,[op.id],e=>{
    if(!bound(e)||!['preserve','follow'].includes(op.mode))fail('explicit bound reassignment required.');
    math.resolveMusicalPitch(p.context,op.identity);const a=e.pitchAnchor,b=op.identity;
    if(a.kind===b.kind&&(a.kind==='interval'?a.rootId===b.rootId&&math.equalIntervalValues(a.interval,b.interval):math.qualifiedPitchPositionKey(a.position)===math.qualifiedPitchPositionKey(b.position)))return e;
    return music.reassignPitchContour(e,p.context,p.context,b,{mode:op.mode});
   });break;
   case 'detach':document=selectedTransform(doc,op.ids,e=>bound(e)?music.detachPitchContour(e,p.context):e);break;
   case 'transpose':document=selectedTransform(doc,op.ids,e=>music.transposePitchContourExact(e,p.context,op.interval,{degreePolicy:op.degreePolicy??'reject'}));break;
   case 'convert-degrees':{
    if(op.confirmed!==true)fail('explicit degree-to-interval conversion required.');
    document=selectedTransform(doc,op.ids,e=>{
     if(!bound(e)||e.pitchAnchor.kind!=='degree')return e;
     const old=math.resolveMusicalPitch(p.context,e.pitchAnchor);
     return music.reassignPitchContour(e,p.context,p.context,math.intervalPitchIdentity(old.rootId,old.interval),{mode:'follow'});
    });break;
   }
   case 'quantize-pitch':({document,details}=quantize(doc,settings,op));break;
   case 'retune-knots':document=retuneKnots(doc,settings,op);break;
   case 'move-rhythm':({document,details}=rhythmicMove(doc,op.ids,op,settings));if(op.deltaCents!==undefined)document=selectedTransform(document,op.ids,e=>music.translatePitchContour(e,p.context,finite(op.deltaCents)));break;
   case 'convert-time':document=convert(doc,op);break;
   case 'tempo':{const t=boundedTempo(op.tempoMap);document=sameCanonical(t,p.tempoMap)?doc:finish(doc,p.events,{tempoMap:t});break;}
   case 'rhythm':{const r=boundedRhythm(op.rhythm),given=Object.hasOwn(op,'tempoMap')?boundedTempo(op.tempoMap):p.tempoMap,t=sameCanonical(given,p.tempoMap)?p.tempoMap:given;document=sameCanonical(r,doc.rhythm)&&sameCanonical(t,p.tempoMap)?doc:finish(doc,p.events,{rhythmGrid:r,tempoMap:t});
    if(Object.hasOwn(op,'guides')){const g=validateGuides(op.guides);if(JSON.stringify(g)!==JSON.stringify(document.guides))document=createPitchDocument({...document,guides:g});}
    break;}
  }
  if(['bind','reassign','detach','transpose','convert-degrees'].includes(op.kind))music.validatePitchDependencyProject(document.project);
  if(document.project.context!==p.context)fail('context changes require dependency transaction.');
  return freeze({document,realized:music.realizePitchContourProject(document.project),details});
 }));
}
