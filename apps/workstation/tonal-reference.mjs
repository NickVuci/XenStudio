// B.03.6d pure authoring commands. These produce proposed contexts only;
// the workstation coordinator is the sole authority for dependency commits.
import * as m from '../../packages/xen-math/index.mjs';
import {identity,record,string,bigintString} from '../../packages/xen-music/strict-json.mjs';
const freeze=Object.freeze;
const empty=()=>m.createPitchIdentityContext([],m.createPitchReferenceCollection(),[]);
const id=s=>identity(s,'$.id');
function fail(message){throw new RangeError('Tonal reference: '+message);}
function int(s,min,max){
 if(typeof s!=='string'||s.length>12||! /^-?(?:0|[1-9]\d*)$/.test(s))fail('expected integer.');
 const n=Number(s);if(!Number.isSafeInteger(n)||n<min||n>max)fail('integer outside supported range.');return n;
}
export function parseTonalRatio(input,{nonnegative=false,bits=128}={}){
 const s=string(input,1024,'$.ratio').trim();
 if(!/^(?:0|[1-9]\d*)(?:\/[1-9]\d*)?$/.test(s))fail('use a positive integer or exact fraction.');
 const [n,d='1']=s.split('/');
 const nn=bigintString(n,bits,'$.ratio.numerator'),dd=bigintString(d,bits,'$.ratio.denominator');
 const r=m.BigRational.from(BigInt(nn),BigInt(dd));
 if(r.num<0n||!nonnegative&&r.num===0n)fail('ratio must be positive.');return r;
}
export function parseTonalInterval(input){
 const s=string(input,8192,'$.interval').trim();
 // Explicit canonical prime-exponent key, e.g. key:2:1/22.
 return s.startsWith('key:')?m.parseIntervalValueKey(s.slice(4)):m.normalizeIntervalValue(m.makeRationalExpr(parseTonalRatio(s)));
}
function hz(value){if(typeof value!=='number'||!Number.isFinite(value)||value<=0)fail('root Hz must be finite and positive.');return value;}
function byId(rows,key){const r=rows.find(x=>x.id===key);if(!r)fail('unknown identity '+key+'.');return r;}
function period(s){return s===''?null:parseTonalInterval(s);}
function rows(text){
 const s=string(text,262144,'$.members'),lines=s.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(!lines.length||lines.length>512)fail('member count outside 1–512.');
 return lines.map(line=>{
  const [name,value,...label]=line.split(/\s+/);if(!value)fail('each row requires member ID and exact interval.');
  const caption=label.join(' ');return {id:id(name),interval:parseTonalInterval(value),...(caption?{label:string(caption,256,'$.label')}: {})};
 });
}
function baseScale(ref){if(ref.source.kind!=='scale')fail('source is not a scale.');const s=ref.source.scale;return s.scale??s;}
function sourceKind(ref){return ref.source.kind==='tuning'?'tuning':baseScale(ref).degrees[0]?.provenance[0]?.kind??'scale';}
export function describeTonalReference(ref){
 return freeze({id:ref.id,kind:sourceKind(ref),period:ref.period===null?'finite':m.intervalValueKey(ref.period)||'1/1',members:ref.members.length,acousticDegrees:new Set(ref.members.map(x=>m.intervalValueKey(x.interval))).size});
}
// Per-track roots are a projection for drawing and snapping. Keep the
// symbolic references and existing event identities in the project intact.
const trackViews=new WeakMap();
export function trackCollection(collection,hz){
 if(!collection||!hz)return collection;
 let views=trackViews.get(collection);
 if(!views){views=new Map();trackViews.set(collection,views);}
 if(!views.has(hz)){
  if(views.size>=8)views.clear();
  views.set(hz,m.createPitchReferenceCollection(collection.references.map(r=>reRoot(r,hz))));
 }
 return views.get(hz);
}
function reRoot(ref,newHz,newId=ref.id){
 if(ref.source.kind==='scale')return m.createScalePitchReference(newId,ref.source.scale,newHz);
 const t=ref.source.tuning,d=m.divisionConstruction(t),chain=m.chainConstruction(t);
 const next=d?m.createIntervalDivisionTuning({...d,id:t.id,rootHz:newHz}):chain?m.createChainTuning(t.id,newHz,chain):m.createTuningReference({id:t.id,rootHz:newHz,period:t.period,members:t.members});
 return m.createTuningPitchReference(newId,next,ref.origin);
}
function construct(spec,root,c){
 const {referenceId,kind}=spec,rootHz=root.hz;
 if(kind==='equal'){
  const p=period(spec.period);if(!p)fail('equal division requires a period.');
  const tuning=m.createIntervalDivisionTuning({id:referenceId,rootHz,repetition:'periodic',division:{span:p,divisions:int(spec.divisions,1,512),family:'ED',direction:'ascending'}});
  return {ref:m.createTuningPitchReference(referenceId,tuning),summary:'Equal division of exact period'};
 }
 if(kind==='chain'){
  const p=period(spec.period);if(!p)fail('chain requires a period.');
  const generator=parseTonalInterval(spec.generator);
  const mapping=spec.mappingKey?m.catalogMapping(spec.mappingKey):undefined;
  const tuning=m.createChainTuning(referenceId,rootHz,{period:p,generator,count:int(spec.count,1,512),down:int(spec.down,0,511),mapping});
  return {ref:m.createTuningPitchReference(referenceId,tuning),summary:mapping?'Mapped generator chain':'Generator chain'};
 }
 if(kind==='ratios'){
  const tuning=m.createTuningReference({id:referenceId,rootHz,period:period(spec.period),members:rows(spec.members)});
  return {ref:m.createTuningPitchReference(referenceId,tuning),summary:tuning.period?'Periodic exact inventory':'Finite exact inventory'};
 }
 if(kind==='duplicate'){
  const from=byId(c.collection.references,id(spec.source));return {ref:reRoot(from,rootHz,referenceId),summary:'Duplicate exact source; new reference identity'};
 }
 let scale,summary;
 if(kind==='mapped'){
  scale=mappedScale(spec);
  summary='Mapped JI scale · '+spec.mappingKey;
 }else if(kind==='scale'||kind==='mos-selection'){
  const ref=byId(c.collection.references,id(spec.source));
  if(ref.source.kind!=='tuning')fail('choose a tuning source.');
  const ids=string(spec.memberIds,32768,'$.memberIds').trim().split(/[\s,]+/).filter(Boolean).map(id);
  if(ids.length>512)fail('scale member limit exceeded.');
  if(kind==='mos-selection'){
   const pattern=m.rotateMosPattern(m.createMosPattern(int(spec.large,1,256),int(spec.small,1,256)),int(spec.rotation,-1000000,1000000));
   scale=m.createMosSelection(referenceId,ref.source.tuning,ids,pattern,parseTonalRatio(spec.largeWeight),parseTonalRatio(spec.smallWeight));
  }else scale=m.createScaleFromTuning(referenceId,ref.source.tuning,ids);
  // Preserve tuning reference origin, not just the underlying inventory.
  if(m.intervalValueKey(ref.origin))scale=m.transposeExactScale(scale,ref.origin);
  summary='Scale from selected nominal tuning members';
 }else if(kind==='generator'){
  scale=m.createGeneratorScale({id:referenceId,period:period(spec.period),generator:parseTonalInterval(spec.generator),seed:parseTonalInterval(spec.seed),start:BigInt(int(spec.start,-1000000,1000000)),count:int(spec.count,1,512)});
  summary='Exact generator chain';
 }else if(kind==='mos'){
  const p=period(spec.period);if(!p)fail('MOS requires a period.');
  const pattern=m.rotateMosPattern(m.createMosPattern(int(spec.large,1,256),int(spec.small,1,256)),int(spec.rotation,-1000000,1000000));
  const realized=m.realizeMosWeights(pattern,referenceId,p,parseTonalRatio(spec.largeWeight),parseTonalRatio(spec.smallWeight,{nonnegative:true}));
  scale=realized.scale;summary=pattern.notation+' · '+spec.largeWeight+':'+spec.smallWeight+' · '+realized.form+' · '+realized.nominalDegrees.length+' nominal degrees. The MOS recipe is saved with the scale.';
 }else fail('unknown construction.');
 if(spec.transpose&&spec.transpose!=='1/1')scale=m.transposeExactScale(scale,parseTonalInterval(spec.transpose));
 if(spec.mode!==undefined&&spec.mode!==''){
  const index=int(spec.mode,0,scale.degrees.length-1);scale=m.createExactScaleMode(scale,scale.degrees[index].id);
 }
 return {ref:m.createScalePitchReference(referenceId,scale,rootHz),summary};
}
export function proposeTonalContext(context,command){
 return m.withRationalDocumentBudget(()=>m.withSymbolicDocumentBudget(()=>{
  const c=context??empty(),roots=[...c.roots],references=[...c.collection.references],bindings=[...c.bindings],retain=[],added=[];
  let summary;
  function addRoot(rootId,frequency){id(rootId);if(roots.some(r=>r.id===rootId))fail('root ID already exists; explicitly select the existing root.');const root=freeze({id:rootId,hz:hz(frequency)});roots.push(root);return root;}
  if(!command||typeof command!=='object')fail('expected authoring command.');
  const shape={'add-root':['kind','rootId','hz'],'root-hz':['kind','rootId','hz'],'remove-root':['kind','rootId'],'remove-reference':['kind','referenceId'],'create':['kind','spec'],'replace':['kind','spec','continuity'],'remove-root-and-references':['kind','rootId']}[command.kind];
  if(!Array.isArray(shape))fail('unknown reference action.');record(command,shape,[],'$.command');
  switch(command.kind){
   case 'add-root':addRoot(command.rootId,command.hz);summary='Create independent root '+command.rootId;break;
   case 'root-hz':{
    const root=byId(roots,id(command.rootId)),frequency=hz(command.hz);
    if(frequency===root.hz)return freeze({context,options:freeze({retainReferenceIds:freeze([])}),added:freeze([]),summary:'Root unchanged'});
    roots[roots.indexOf(root)]={id:root.id,hz:frequency};
    for(let i=0;i<references.length;i++)if(bindings.find(b=>b.referenceId===references[i].id).rootId===root.id){
     retain.push(references[i].id);references[i]=reRoot(references[i],frequency);
    }
    summary='Change stable root '+root.id+' from '+root.hz+' to '+frequency+' Hz; '+retain.length+' references follow.';break;
   }
   case 'remove-root-and-references':{
    const root=byId(roots,id(command.rootId));const removed=new Set(bindings.filter(b=>b.rootId===root.id).map(b=>b.referenceId));
    for(let i=references.length-1;i>=0;i--)if(removed.has(references[i].id))references.splice(i,1);
    for(let i=bindings.length-1;i>=0;i--)if(removed.has(bindings[i].referenceId))bindings.splice(i,1);
    roots.splice(roots.indexOf(root),1);summary='Remove root '+root.id+' and '+removed.size+' references';break;
   }
   case 'remove-root':{
    const root=byId(roots,id(command.rootId));
    if(bindings.some(b=>b.rootId===root.id))fail('remove its references first; root dependencies are checked separately.');
    roots.splice(roots.indexOf(root),1);summary='Remove root '+root.id;break;
   }
   case 'remove-reference':{
    const ref=byId(references,id(command.referenceId));references.splice(references.indexOf(ref),1);
    bindings.splice(bindings.findIndex(b=>b.referenceId===ref.id),1);summary='Remove reference '+ref.id;break;
   }
   case 'replace':
   case 'create':{
    const spec=command.spec;
    record(spec,['referenceId','kind','newRoot','rootId'],['rootHz','period','divisions','members','source','memberIds','generator','seed','start','count','large','small','largeWeight','smallWeight','rotation','transpose','mode','mappingKey','down'],'$.spec');
    if(typeof spec.newRoot!=='boolean')fail('root choice must be explicit.');const refId=id(spec.referenceId);
    const old=references.find(r=>r.id===refId),replacing=command.kind==='replace';
    if(replacing?!old:!!old)fail(replacing?'unknown reference to replace.':'reference ID already exists; choose a new identity.');
    if(replacing&&typeof command.continuity!=='boolean')fail('explicit continuity decision required.');
    const root=spec.newRoot?addRoot(spec.rootId,spec.rootHz):byId(roots,id(spec.rootId));
    const built=construct(spec,root,c);
    if(replacing){
     const b=bindings.find(b=>b.referenceId===refId);
     if(command.continuity&&b.rootId!==root.id)fail('nominal continuity requires unchanged root identity.');
     if(command.continuity)retain.push(refId);
     references[references.indexOf(old)]=built.ref;bindings[bindings.indexOf(b)]={referenceId:refId,rootId:root.id};
    }else{references.push(built.ref);bindings.push({referenceId:refId,rootId:root.id});added.push(refId);}
    summary=(replacing?'Replace: ':'')+built.summary+' · '+refId+' · '+built.ref.members.length+' nominal members';break;
   }
   default:fail('unknown reference action.');
  }
  const next=m.createPitchIdentityContext(roots,m.createPitchReferenceCollection(references),bindings);
  return freeze({context:next,options:freeze({retainReferenceIds:freeze(retain)}),added:freeze(added),summary});
 }));
}
// Explicitly separate rendering and snap target sets. Adding a reference
// shows it, but never adds any of its members to the snap targets.
export function newReferenceVisibility(context,settings,added){
 const ids=new Set(added);
 return [...settings.pitchVisible,...context.collection.references.filter(r=>ids.has(r.id)).flatMap(r=>r.members.map(member=>({referenceId:r.id,memberId:member.id})))];
}
export function exactIntervalLabel(interval){
 const key=m.intervalValueKey(interval);
 if(!key)return '1/1';
 // Avoid expanding arbitrary exact values just for a label.
 return key.length>160?key.slice(0,157)+'…':key;
}

function mappedScale(spec){
 const map=m.catalogMapping(spec.mappingKey),period=m.parseExactInterval('2');
 const generator=m.parseExactInterval(spec.generator);
 const tuning=m.createTemperamentGeneratorTuning(map,[m.powerIntervalValue(period,m.BigRational.from(1n,map.matrix[0][0])),generator]);
 const ratios=spec.members.trim().split(/\s+/);
 if(!ratios.length||ratios.length>512)throw Error('Expected 1–512 source ratios.');
 const members=ratios.map((r,i)=>({id:'ji-'+i,interval:m.parseExactInterval(r)}));
 return m.createScaleFromTemperament({id:spec.referenceId,period,tuning,members});
}
