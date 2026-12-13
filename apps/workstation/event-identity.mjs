// B.03.6e: exact target selection, native knot metadata and dependency draft
// classification. Nothing here commits a document or infers a nominal member.
import * as m from '../../packages/xen-math/index.mjs';
import * as music from '../../packages/xen-music/index.mjs';
import {parseTonalInterval,exactIntervalLabel} from './tonal-reference.mjs';
import {bigintString,record} from '../../packages/xen-music/strict-json.mjs';
import {nativeEventId} from './native-canvas-edit.mjs';
const freeze=Object.freeze;
export function parseIdentityTarget(context,draft){
 if(!context)throw RangeError('Create a tonal root or reference first.');
 let identity;
 if(draft?.kind==='interval'){
  record(draft,['kind','rootId','interval'],[],'$.target');
  identity=m.intervalPitchIdentity(draft.rootId,parseTonalInterval(draft.interval));
 }else if(draft?.kind==='degree'){
  record(draft,['kind','referenceId','memberId','periodIndex'],[],'$.target');
  identity=m.degreePitchIdentity({referenceId:draft.referenceId,memberId:draft.memberId,periodIndex:bigintString(draft.periodIndex,21,'$.target.periodIndex')});
 }else throw RangeError('Explicit interval or qualified degree target required.');
 m.resolveMusicalPitch(context,identity);
 return identity;
}
export function identityDescription(identity){
 if(!identity||identity.kind==='absolute')return 'Absolute';
 if(identity.kind==='interval')return 'Interval · '+identity.rootId+' × '+exactIntervalLabel(identity.interval);
 const p=identity.position;return 'Degree · '+p.referenceId+'/'+p.memberId+' @ '+String(p.periodIndex);
}
export function nativeIdentityInfo(event,context){
 const bound=music.isPitchAnchoredContour(event),realized=music.realizeNativePitchContour(event,context),n=realized.anchor==='seconds'?realized.event:realized,coordinate=event.anchor==='seconds'?'offsetSeconds':'offsetBeats';
 const knots=freeze(n.pitchCurve.map((k,i)=>freeze({index:i,offset:k[coordinate],pitch:k.pitch,hz:m.pitchToHz(k.pitch)})));
 const resolved=bound?m.resolveMusicalPitch(context,event.pitchAnchor):null;
 return freeze({id:nativeEventId(event),kind:bound?event.pitchAnchor.kind:'absolute',identity:bound?event.pitchAnchor:null,description:identityDescription(bound?event.pitchAnchor:null),anchor:event.anchor,knots,knotIndex:bound?event.knotIndex:null,anchorHz:resolved?.hz??null,displacementCents:bound?event.displacementCents:null,rootId:resolved?.rootId??null});
}
function affectedDependenciesWithinBudget(project,proposal){
  const old=project.context,next=proposal.context,retain=new Set(proposal.options.retainReferenceIds),out=[];
  const roots=new Map(next?.roots.map(r=>[r.id,r])??[]),refs=new Map(next?.collection.references.map(r=>[r.id,r])??[]);
  const oldRefs=new Map(old?.collection.references.map(r=>[r.id,r])??[]),bindings=new Map(next?.bindings.map(b=>[b.referenceId,b.rootId])??[]);
  const oldRoots=new Map(old?.roots.map(r=>[r.id,r])??[]);
  for(const event of project.events){
   if(!music.isPitchAnchoredContour(event))continue;
   const identity=event.pitchAnchor,resolved=m.resolveMusicalPitch(old,identity),root=roots.get(resolved.rootId);
   const position=identity.kind==='degree'?identity.position:null;
   let reason='',canRetain=!!root;
   if(!root)reason='Root removed';
   else if(position){
    const ref=refs.get(position.referenceId);
    if(!ref||bindings.get(position.referenceId)!==resolved.rootId){canRetain=false;reason='Reference removed or root rebound';}
    else if(ref!==oldRefs.get(position.referenceId)&&!retain.has(position.referenceId)){canRetain=false;reason='No declared nominal continuity';}
    else if(!ref.members.some(x=>x.id===position.memberId)||ref.period===null&&position.periodIndex!==0n){canRetain=false;reason='Nominal member or period position removed';}
    else if(ref!==oldRefs.get(position.referenceId))reason='Reference replaced';
   }
   if(!reason&&root&&root.hz!==oldRoots.get(root.id)?.hz)reason='Root frequency changed';
   if(reason)out.push(freeze({eventId:event.id,identity,description:identityDescription(identity),reason,canRetain}));
  }
  return freeze(out);
}
export function affectedDependencies(project,proposal){
 return m.withRationalDocumentBudget(()=>m.withSymbolicDocumentBudget(()=>affectedDependenciesWithinBudget(project,proposal)));
}
// All affected events require an explicit choice, including those whose
// nominal identity can be retained. No implicit detach or nearest degree.
export function dependencyOptions(project,proposal,choices){
 return m.withRationalDocumentBudget(()=>m.withSymbolicDocumentBudget(()=>{
 const affected=affectedDependenciesWithinBudget(project,proposal),byId=new Map(affected.map(r=>[r.eventId,r]));
 if(!Array.isArray(choices)||choices.length!==affected.length)throw RangeError('Choose an action for every affected event.');
 const seen=new Set(),actions=[];
 for(const choice of choices){
  const row=byId.get(choice?.eventId);if(!row||seen.has(row.eventId))throw RangeError('Unknown or duplicate dependency choice.');
  seen.add(row.eventId);
  if(choice.kind==='detach'){record(choice,['eventId','kind'],[],'$.choice');actions.push(freeze({eventId:row.eventId,kind:'detach'}));}
  else if(choice.kind==='retain'){
   record(choice,['eventId','kind','mode'],[],'$.choice');
   if(!row.canRetain)throw RangeError('Cannot retain removed identity: '+row.eventId);
   if(!['preserve','follow'].includes(choice.mode))throw RangeError('Choose preserve or follow.');
   if(choice.mode==='preserve')actions.push(freeze({eventId:row.eventId,kind:'reassign',identity:row.identity,mode:'preserve'}));
  }else if(choice.kind==='reassign'){
   record(choice,['eventId','kind','mode','target'],[],'$.choice');
   if(!['preserve','follow'].includes(choice.mode))throw RangeError('Choose preserve or follow.');
   actions.push(freeze({eventId:row.eventId,kind:'reassign',identity:parseIdentityTarget(proposal.context,choice.target),mode:choice.mode}));
  }else throw RangeError('Explicit dependency choice required: '+row.eventId);
 }
 return freeze({...proposal.options,actions:freeze(actions)});
 }));
}
export function describeEventPreview(before,plan,ids){
 const a=new Map(before.realized.events.map(e=>[e.id,e])),b=new Map(plan.realized.events.map(e=>[e.id,e]));
 const oldNative=new Map(before.value.project.events.map(e=>[nativeEventId(e),e])),newNative=new Map(plan.document.project.events.map(e=>[nativeEventId(e),e]));
 const bounds=e=>{let low=Infinity,high=-Infinity;for(const k of e.pitchCurve){low=Math.min(low,k.pitch);high=Math.max(high,k.pitch);}return freeze([m.pitchToHz(low),m.pitchToHz(high)]);};
 return freeze(ids.map(id=>{
  const old=a.get(id),next=b.get(id),oe=oldNative.get(id),ne=newNative.get(id);
  if(!old||!next||!oe||!ne)throw RangeError('Unknown preview event.');
  const oi=nativeIdentityInfo(oe,before.value.project.context),ni=nativeIdentityInfo(ne,plan.document.project.context);
  return freeze({id,before:oi.description,after:ni.description,beforeHz:bounds(old),afterHz:bounds(next),deltaCents:next.pitchCurve[0].pitch-old.pitchCurve[0].pitch,anchorDeltaCents:oi.anchorHz===null||ni.anchorHz===null?null:1200*Math.log2(ni.anchorHz/oi.anchorHz),anchorHz:ni.anchorHz,displacementCents:ni.displacementCents,knotIndex:ni.knotIndex,anchor:ni.anchor,durationDelta:next.duration-old.duration});
 }));
}
