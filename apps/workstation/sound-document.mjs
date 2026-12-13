// B.05.8a — the optional `sound` section of xen-workstation-project-v1 (D-007, D-035 Q1).
// A sidecar keyed by event ID: musical identity (pitchContext, music, rhythm) is never touched.
// Pure (no Web Audio). Validation rejects, never repairs; the only tolerated unknowns are instrument
// definitions this build does not have (kept verbatim and reported as unavailable, proposal §9.2).
import * as S from '../../packages/xen-audio/instruments.mjs';
import * as X from '../../packages/xen-audio/synthesis.mjs';
import {record,reject,at} from '../../packages/xen-music/strict-json.mjs';

export const SOUND_VERSION=1;
export const SOUND_LIMITS=Object.freeze({instruments:4096,knots:262144,eventEntries:100000});
const SOUND_KEYS=['version','defaultInstrument','instruments','events','routing','mix','assets'];
const freeze=Object.freeze,own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const dangerous=new Set(['__proto__','constructor','prototype']);

function deepFreeze(v){if(v&&typeof v==='object'){Object.values(v).forEach(deepFreeze);Object.freeze(v);}return v;}
const plainCopy=v=>deepFreeze(JSON.parse(JSON.stringify(v)));
function map(o,path,max){
 if(!o||typeof o!=='object'||Array.isArray(o)||![Object.prototype,null].includes(Object.getPrototypeOf(o)))reject('FIELDS',path,'expected an object map.');
 const keys=Object.keys(o);
 if(keys.length>max)reject('LIMIT',path,'too many entries (at most '+max+').');
 for(const k of keys)if(dangerous.has(k))reject('FIELDS',path,'forbidden key.');
 return keys.sort();
}
/** True when this build can play the instance's definition. */
export function definitionAvailable(definition){
 try{S.getDefinition(definition.id,definition.version);return true;}catch{return false;}
}
const engineOf=instance=>definitionAvailable(instance.definition)?S.getDefinition(instance.definition.id,instance.definition.version).engine:null;
// Sample zones an instrument plays: a retired xs.sample instrument's, or a hybrid instrument's when a source is of type sample.
export const sampleZones=instance=>instance.definition.id==='xs.sample'?instance.values.zones??[]
 :engineOf(instance)==='xs-hybrid'&&(instance.values['a.mode']==='sample'||instance.values['b.mode']==='sample')?instance.values['sample.zones']:[];

function checkInstance(raw,id,path){
 record(raw,['instanceId','name','definition','values','presetOrigin'],[],path);
 if(raw.instanceId!==id)reject('ID',path+'.instanceId','must equal its key.');
 if(typeof raw.name!=='string'||!raw.name||raw.name.length>200)reject('STRING',path+'.name','invalid name.');
 record(raw.definition,['id','version'],[],path+'.definition');
 if(typeof raw.definition.id!=='string'||!S.ID.test(raw.definition.id)||!Number.isSafeInteger(raw.definition.version)||raw.definition.version<1)
  reject('ID',path+'.definition','invalid definition reference.');
 let origin=null;
 if(raw.presetOrigin!==null){record(raw.presetOrigin,['presetId'],[],path+'.presetOrigin');
  if(typeof raw.presetOrigin.presetId!=='string'||!S.ID.test(raw.presetOrigin.presetId))reject('ID',path+'.presetOrigin.presetId','invalid preset id.');
  origin=freeze({presetId:raw.presetOrigin.presetId});}
 if(!raw.values||typeof raw.values!=='object'||Array.isArray(raw.values))reject('FIELDS',path+'.values','expected parameter values.');
 // Unknown definition: kept verbatim so a later build (or the author's) still plays it; never rewritten.
 if(!definitionAvailable(raw.definition))return plainCopy(raw);
 const v=at(path,()=>S.validateInstance(raw));
 return freeze({instanceId:v.instanceId,name:v.name,definition:v.definition,values:v.values,presetOrigin:origin});
}
function checkExpression(raw,path,budget){
 record(raw,[],['automation','modulators'],path);
 const out={};
 if(own(raw,'automation')){
  const lanes={};
  for(const target of map(raw.automation,path+'.automation',Object.keys(X.TARGETS).length)){
   const lane=at(path+'.automation.'+target,()=>X.validateLane(raw.automation[target],target));
   budget.knots+=lane.knots.length;lanes[target]=lane;
  }
  out.automation=freeze(lanes);
 }
 if(own(raw,'modulators')){
  if(!Array.isArray(raw.modulators)||raw.modulators.length>X.LANE_LIMITS.modulators)reject('LIMIT',path+'.modulators','up to '+X.LANE_LIMITS.modulators+' modulators.');
  out.modulators=freeze(raw.modulators.map((m,i)=>at(path+'.modulators['+i+']',()=>X.validateModulator(m,i))));
 }
 if(budget.knots>SOUND_LIMITS.knots)reject('LIMIT',path,'project expression exceeds '+SOUND_LIMITS.knots+' knots.');
 return freeze(out);
}

/**
 * Validate a decoded `sound` value against the project's event IDs. Returns the canonical frozen form
 * (key order fixed, defaults resolved) that the writer emits, so written files round-trip byte for byte.
 */
export function validateSound(raw,eventIds,path='$.sound'){
 record(raw,SOUND_KEYS,[],path);
 if(raw.version!==SOUND_VERSION)reject('VERSION',path+'.version','unsupported sound version.');
 const instruments={};
 for(const id of map(raw.instruments,path+'.instruments',SOUND_LIMITS.instruments)){
  if(!S.ID.test(id))reject('ID',path+'.instruments','invalid instance id '+JSON.stringify(id.slice(0,80))+'.');
  instruments[id]=checkInstance(raw.instruments[id],id,path+'.instruments.'+id);
 }
 const known=id=>own(instruments,id);
 if(raw.defaultInstrument!==null&&(typeof raw.defaultInstrument!=='string'||!known(raw.defaultInstrument)))
  reject('REFERENCE',path+'.defaultInstrument','must be null or an instrument id.');
 const live=new Set(eventIds),events={},budget={knots:0};
 for(const id of map(raw.events,path+'.events',SOUND_LIMITS.eventEntries)){
  const p=path+'.events.'+id,e=raw.events[id];
  if(!live.has(id))reject('REFERENCE',p,'no event with this id.');
  record(e,[],['instrument','expression'],p);
  if(!own(e,'instrument')&&!own(e,'expression'))reject('FIELDS',p,'empty sound entry.');
  const entry={};
  if(own(e,'instrument')){if(typeof e.instrument!=='string'||!known(e.instrument))reject('REFERENCE',p+'.instrument','unknown instrument.');entry.instrument=e.instrument;}
  if(own(e,'expression'))entry.expression=checkExpression(e.expression,p+'.expression',budget);
  events[id]=freeze(entry);
 }
 const mix=raw.mix===null?null:at(path+'.mix',()=>X.validateMix(raw.mix));
 const buses=new Set(mix?mix.buses.map(b=>b.busId):[]),routing={};
 for(const id of map(raw.routing,path+'.routing',SOUND_LIMITS.instruments)){
  if(!known(id))reject('REFERENCE',path+'.routing.'+id,'unknown instrument.');
  if(!buses.has(raw.routing[id]))reject('REFERENCE',path+'.routing.'+id,'unknown bus.');
  routing[id]=raw.routing[id];
 }
 const assets={};
 for(const id of map(raw.assets,path+'.assets',SOUND_LIMITS.instruments)){
  const m=at(path+'.assets.'+id,()=>X.checkAssetManifest(raw.assets[id]));
  if(m.assetId!==id)reject('ID',path+'.assets.'+id,'assetId must equal its key.');
  assets[id]=m;
 }
 // Every sample zone names an asset whose manifest (hash, licence) travels with the project.
 for(const inst of Object.values(instruments))
  for(const z of sampleZones(inst))if(!own(assets,z.assetId))reject('REFERENCE',path+'.instruments.'+inst.instanceId,'sample asset '+z.assetId+' has no manifest in sound.assets.');
 return freeze({version:SOUND_VERSION,defaultInstrument:raw.defaultInstrument,instruments:freeze(instruments),events:freeze(events),
  routing:freeze(routing),mix,assets:freeze(assets)});
}

/** An empty sound section: every event plays the built-in basic oscillator (today's sound). */
export const emptySound=()=>freeze({version:SOUND_VERSION,defaultInstrument:null,instruments:freeze({}),events:freeze({}),routing:freeze({}),mix:null,assets:freeze({})});
export const isEmptySound=s=>s===null||(s.defaultInstrument===null&&!Object.keys(s.instruments).length&&!Object.keys(s.events).length&&s.mix===null&&!Object.keys(s.assets).length);

/** The instance an event plays, or null for the built-in basic oscillator. */
export function instrumentFor(sound,eventId){
 if(!sound)return null;
 const id=(eventId===null?undefined:sound.events[eventId]?.instrument)??sound.defaultInstrument;
 return id===null||id===undefined?null:sound.instruments[id];
}

/**
 * Loss report (proposal §9.2): what will not be heard as saved. `assetAvailable(assetId)` says whether
 * the run-time asset registry holds a verified copy (default: the xensound registry).
 */
export function soundReport(sound,eventIds,{assetAvailable=id=>X.getSampleAsset(id)!==null}={}){
 const empty={unavailableInstruments:[],missingAssets:[],inactiveLanes:[],ok:true};
 if(!sound)return freeze(empty);
 const users=new Map();
 for(const id of eventIds){const inst=instrumentFor(sound,id);if(inst){if(!users.has(inst.instanceId))users.set(inst.instanceId,[]);users.get(inst.instanceId).push(id);}}
 const unavailable=[],missing=new Map(),inactive=[];
 for(const inst of Object.values(sound.instruments)){
  const events=users.get(inst.instanceId)??[];
  if(!definitionAvailable(inst.definition)){unavailable.push(freeze({instanceId:inst.instanceId,name:inst.name,definition:inst.definition.id+'@'+inst.definition.version,eventIds:freeze(events)}));continue;}
  for(const z of sampleZones(inst))if(!assetAvailable(z.assetId)){
   const m=missing.get(z.assetId)??{assetId:z.assetId,instanceIds:[],eventIds:[]};
   if(!m.instanceIds.includes(inst.instanceId)){m.instanceIds.push(inst.instanceId);m.eventIds.push(...events);}
   missing.set(z.assetId,m);
  }
 }
 for(const id of eventIds){
  const expression=sound.events[id]?.expression;if(!expression)continue;
  const inst=instrumentFor(sound,id);
  const targets=[...Object.keys(expression.automation??{}),...(expression.modulators??[]).map(m=>m.target)];
  const accepted=inst&&definitionAvailable(inst.definition)?X.expressionTargets(S.getDefinition(inst.definition.id,inst.definition.version)):[];
  for(const target of new Set(targets))if(!accepted.includes(target))
   inactive.push(freeze({eventId:id,target,instanceId:inst?.instanceId??null}));
 }
 const report={unavailableInstruments:freeze(unavailable),missingAssets:freeze([...missing.values()].map(m=>freeze({...m,instanceIds:freeze(m.instanceIds),eventIds:freeze(m.eventIds)}))),
  inactiveLanes:freeze(inactive)};
 report.ok=!report.unavailableInstruments.length&&!report.missingAssets.length&&!report.inactiveLanes.length;
 return freeze(report);
}

// ---- Edits (B.05.8b). Each returns plain sound data; createPitchDocument validates the result. ----
const base=sound=>sound??emptySound();
const withEvents=(sound,events)=>({...sound,events});
function entryWithout(entry,key){const {[key]:_,...rest}=entry??{};return Object.keys(rest).length?rest:null;}
function setEntry(events,id,entry){const next={...events};if(entry)next[id]=entry;else delete next[id];return next;}

/** Add (or replace with an identical copy) an instrument instance. A different instance under an existing id is refused. */
export function addInstrument(sound,instance){
 const s=base(sound),v=S.validateInstance(instance),existing=s.instruments[v.instanceId];
 const stored={instanceId:v.instanceId,name:v.name,definition:v.definition,values:v.values,presetOrigin:instance.presetOrigin??null};
 if(existing&&JSON.stringify(existing)!==JSON.stringify(stored))throw new RangeError('Instrument '+v.instanceId+' already exists with different settings; edit it or use a new id.');
 return {...s,instruments:{...s.instruments,[v.instanceId]:stored}};
}
/** Assign an instrument (or null: the project default) to events; one transaction, undoable as one step. */
export function assignInstrument(sound,eventIds,instanceId){
 const s=base(sound);
 if(instanceId!==null&&!own(s.instruments,instanceId))throw new RangeError('Unknown instrument '+instanceId+'.');
 const events={...s.events};
 for(const id of eventIds){
  const entry=events[id],next=instanceId===null?entryWithout(entry,'instrument'):{...entry,instrument:instanceId};
  if(next)events[id]=next;else delete events[id];
 }
 return withEvents(s,events);
}
export function setDefaultInstrument(sound,instanceId){
 const s=base(sound);
 if(instanceId!==null&&!own(s.instruments,instanceId))throw new RangeError('Unknown instrument '+instanceId+'.');
 return {...s,defaultInstrument:instanceId};
}
/** Parameter edit of a shared instance (every event using it changes; that is what an instance is). */
export function editInstrument(sound,instanceId,changes,{name}={}){
 const s=base(sound),inst=s.instruments[instanceId];
 if(!inst)throw new RangeError('Unknown instrument '+instanceId+'.');
 if(!definitionAvailable(inst.definition))throw new RangeError('Instrument '+instanceId+' uses a definition this build does not have; it cannot be edited here.');
 const edited=S.editInstance(inst,changes,{name});
 return {...s,instruments:{...s.instruments,[instanceId]:{...inst,name:edited.name,values:edited.values}}};
}
/** Replace an instrument of a retired definition (XenSound D-049) with its hybrid conversion, keeping its ID,
 * name, assignments and routing. values (optional) are hybrid values edited after the conversion. */
export function convertInstrument(sound,instanceId,values=null){
 const s=base(sound),inst=s.instruments[instanceId];
 if(!inst)throw new RangeError('Unknown instrument '+instanceId+'.');
 if(!X.isLegacyDefinition(inst.definition.id))throw new RangeError('Instrument '+instanceId+' is not of a retired definition.');
 const converted=X.toHybrid(inst).instance,origin=inst.presetOrigin?.presetId,preset=origin&&X.bankEntry(origin)?.preset;
 const source=preset&&preset.definition.id===converted.definition.id?{...preset,values:values??converted.values}:{definition:converted.definition,values:values??converted.values};
 const next=S.instantiate(source,{instanceId,name:inst.name});
 return {...s,instruments:{...s.instruments,[instanceId]:next}};
}
/** Balance control (basic workflow): change the output level by deltaDb (the definition's output.level range applies). */
export function trimInstrument(sound,instanceId,deltaDb){
 const inst=base(sound).instruments[instanceId];
 if(!inst)throw new RangeError('Unknown instrument '+instanceId+'.');
 if(!Number.isFinite(deltaDb))throw new RangeError('Level change must be finite.');
 return editInstrument(sound,instanceId,{'output.level':inst.values['output.level']*10**(deltaDb/20)});
}
/** Copy an instance under a new id and assign it to the given events ("make unique"). */
export function makeUnique(sound,eventIds,instanceId,newId){
 const s=base(sound),inst=s.instruments[instanceId];
 if(!inst)throw new RangeError('Unknown instrument '+instanceId+'.');
 if(own(s.instruments,newId))throw new RangeError('Instrument id '+newId+' is taken.');
 const copy=plainCopy({...inst,instanceId:newId});
 const routing=s.routing[instanceId]===undefined?s.routing:{...s.routing,[newId]:s.routing[instanceId]};
 return assignInstrument({...s,instruments:{...s.instruments,[newId]:copy},routing},eventIds,newId);
}
/** Remove instruments no event, default or route uses. */
export function removeUnusedInstruments(sound){
 const s=base(sound),used=new Set([s.defaultInstrument,...Object.values(s.events).map(e=>e.instrument)].filter(Boolean));
 const instruments=Object.fromEntries(Object.entries(s.instruments).filter(([id])=>used.has(id)));
 const routing=Object.fromEntries(Object.entries(s.routing).filter(([id])=>used.has(id)));
 return {...s,instruments,routing};
}
export function setExpression(sound,eventId,expression){
 const s=base(sound),entry=s.events[eventId];
 return withEvents(s,setEntry(s.events,eventId,expression===null?entryWithout(entry,'expression'):{...entry,expression}));
}
export function setMix(sound,mix){
 const s=base(sound),buses=new Set(mix?X.validateMix(mix).buses.map(b=>b.busId):[]);
 // Routes to buses that no longer exist are removed with the mix change (same transaction).
 const routing=Object.fromEntries(Object.entries(s.routing).filter(([,bus])=>buses.has(bus)));
 return {...s,mix,routing};
}
export function setRouting(sound,instanceId,busId){
 const s=base(sound);
 if(!own(s.instruments,instanceId))throw new RangeError('Unknown instrument '+instanceId+'.');
 const routing={...s.routing};if(busId===null)delete routing[instanceId];else routing[instanceId]=busId;
 return {...s,routing};
}
export function addAssetManifest(sound,manifest){
 const s=base(sound),m=X.checkAssetManifest(manifest),existing=s.assets[m.assetId];
 if(existing&&existing.sha256!==m.sha256)throw new RangeError('A different asset is already recorded under '+m.assetId+'.');
 return {...s,assets:{...s.assets,[m.assetId]:m}};
}

/**
 * Sound after a musical edit (proposal §3.2), computed in the same transaction:
 * entries of events that no longer exist are removed; a resized event's event-time lanes follow the
 * D-030 rule (right edge: start-anchored, unchanged; left edge: end-anchored, shifted by the change).
 * Moves, pitch transforms, gain and tempo leave sound unchanged (rhythmic lanes follow the tempo map).
 */
export function carrySound(sound,eventIds,{resized=null}={}){
 if(!sound)return null;
 const live=new Set(eventIds);
 let events=Object.fromEntries(Object.entries(sound.events).filter(([id])=>live.has(id)));
 if(resized){
  const {id,side,oldSeconds,newSeconds}=resized,entry=events[id];
  if(entry?.expression&&side==='left'&&oldSeconds!==newSeconds)
   events={...events,[id]:{...entry,expression:X.resizeExpression(entry.expression,{oldDuration:oldSeconds,newDuration:newSeconds,anchor:'end'})}};
 }
 if(!resized&&Object.keys(events).length===Object.keys(sound.events).length)return sound;
 return {...sound,events};
}
