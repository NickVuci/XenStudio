// Tunings beside the main one. Each is a real stored reference. Edits use the same dependency
// checks and exact interval constructors as the main tuning.
import * as math from 'xencore';
import {
  describeTuning,mosModes,periodText,centsOf,parsePeriod,intervalSpecText,tuningSpec,
  proposeTonalContext,affectedDependencies,dependencyOptions
} from 'xencore/project';

const cache=new WeakMap();
export function describeSystem(ref){
 if(!ref)return null;
 if(ref.source.kind==='tuning')return describeTuning(ref);
 if(!ref.period||!/^mos-\d+$/.test(ref.id))return null;
 if(cache.has(ref))return cache.get(ref);
 const result=readMos(ref);
 cache.set(ref,result);
 return result;
}
// Native MOS scales retain exact intervals. Recover the reduced step ratio
// and rotation only for the small integer patterns offered by this editor.
function readMos(ref){
 const base=ref.source.scale;
 const recipe=math.mosConstruction(base.scale??base);
 if(recipe){
  if(base.scale||!recipe.weights||base.origin.terms.length)return null;
  const {largeCount:large,smallCount:small,degrees}=recipe.pattern;
  const [L,s]=recipe.weights.map(w=>math.parseFraction(w));
  const rotation=Number(degrees[0].id.slice(2));
  if(large+small>64||L.den!==1n||s.den!==1n||L.num>64n||s.num<1n||L.num<=s.num)return null;
  const mode=mosModes(large,small).find(x=>x.rotation===rotation);
  if(mode?.steps!==degrees.map(d=>d.outgoing).join(''))return null;
  return {family:'mos',large,small,largeWeight:Number(L.num),smallWeight:Number(s.num),rotation,period:periodText(ref.period),label:recipe.pattern.notation};
 }
 const n=ref.members.length;
 if(n<2||n>64)return null;
 const p=centsOf(ref.period),points=ref.members.map(m=>centsOf(m.interval));
 const steps=points.map((v,i)=>(points[i+1]??p)-v),lo=Math.min(...steps),hi=Math.max(...steps);
 if(!(lo>0&&hi-lo>1e-7))return null;
 const pattern=steps.map(x=>Math.abs(x-hi)<1e-7?'L':Math.abs(x-lo)<1e-7?'s':'?').join('');
 const large=pattern.split('L').length-1,small=n-large;
 if(pattern.includes('?'))return null;
 const mode=mosModes(large,small).find(x=>x.steps===pattern);
 if(!mode)return null;
 for(let s=1;s<=64;s++){
  const L=Math.round(s*hi/lo);
  if(L<=64&&Math.abs(L*lo-s*hi)<1e-6)return {family:'mos',large,small,largeWeight:L,smallWeight:s,rotation:mode.rotation,period:periodText(ref.period),label:large+'L '+small+'s'};
 }
 return null;
}
function freeId(prefix,list){
 let i=1;while(list.some(x=>x.id===prefix+i))i++;return prefix+i;
}
function propose(c,old,values){
 const refs=c?.collection.references??[],roots=c?.roots??[],family=values.family;
 const id=old?.id??freeId(family+'-',refs);
 const rootId=c?.bindings.find(b=>b.referenceId===id)?.rootId??freeId('R',roots);
 const rootHz=Number(values.rootHz);
 if(!Number.isFinite(rootHz)||rootHz<=0)throw Error('Enter a positive root frequency.');
 let context=c;
 if(old&&old.rootHz!==rootHz){
  if(c.bindings.some(b=>b.referenceId!==id&&b.rootId===rootId))throw Error('Use Advanced references to change this shared root.');
  context=proposeTonalContext(c,{kind:'root-hz',rootId,hz:rootHz}).context;
 }
 const root={rootId,newRoot:!old,...(!old?{rootHz}:{})},period=parsePeriod(values.period);
 let spec;
 if(family==='mos'){
  const {large,small,largeWeight,smallWeight,rotation}=values;
  if(+large + +small>64||+largeWeight<=+smallWeight)throw Error('Choose at most 64 steps and a larger L than s.');
  spec={...root,referenceId:id,kind:'mos',large,small,largeWeight,smallWeight,rotation,period:intervalSpecText(period)};
 }else {
  spec=tuningSpec(values,period,root,id);
 }
 const plan=proposeTonalContext(context,old?{kind:'replace',spec,continuity:true}:{kind:'create',spec});
 return {plan,id};
}

/** What to do with the notes tied to a tuning that changes: they 'follow' it, or 'preserve' their pitch. */
export function answerFor(project,plan,mode){
 const choices=affectedDependencies(project,plan).map(a=>a.canRetain?{eventId:a.eventId,kind:'retain',mode}:{eventId:a.eventId,kind:'detach'});
 return dependencyOptions(project,plan,choices);
}
/** Change some of an added tuning's values and leave the others. Returns what commit() takes. */
export function planSystem(project,ref,patch,mode){
 const {plan,id}=propose(project.context,ref,{rootHz:ref.rootHz,...describeSystem(ref),...patch});
 return {plan:affectedDependencies(project,plan).length?{context:plan.context,options:answerFor(project,plan,mode)}:plan,id};
}

/** One more tuning, on the same root as `beside`. Returns what commit() takes. */
export function planNewSystem(context,values,beside){
 const id=freeId(values.family+'-',context.collection.references),rootId=context.bindings.find(b=>b.referenceId===beside.id).rootId;
 return {plan:proposeTonalContext(context,{kind:'create',spec:tuningSpec(values,parsePeriod(values.period),{rootId,newRoot:false},id)}),id};
}
