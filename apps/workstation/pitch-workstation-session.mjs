// Sole live history. DOM, audio scheduling and storage are host effects.
// No raw document edit or direct context replacement is exposed.
import {trackCollection} from './tonal-reference.mjs';
import * as math from '../../packages/xen-math/index.mjs';
import * as music from '../../packages/xen-music/index.mjs';
import {collectionSelectedLevels} from '../../packages/xen-rhythm/index.mjs';
import {createPitchDocumentSession} from './pitch-document-session.mjs';
import {assertPitchDocument,createPitchDocument,projectEventIds} from './pitch-document.mjs';
import {carrySound} from './sound-document.mjs';
import {prepareNativeEdit,stableGroups,snapGuide} from './native-canvas-edit.mjs';
import {createPitchAdapter,projectAdapterGuides} from './pitch-adapter.mjs';
import {asReferenceCollection} from './rhythm-document.mjs';
import {record} from '../../packages/xen-music/strict-json.mjs';
const freeze=Object.freeze,empty=math.createPitchReferenceCollection();
function fail(code,message){throw Object.assign(new Error(message),{code});}
function explicitSelection(selection){if(selection!=='all'&&selection!=='none'&&!Array.isArray(selection))fail('TYPE','Invalid qualified selection.');return selection;}
const pitchPairs=(doc,selection)=>freeze(math.selectPitchReferenceMembers(doc.project.context?.collection??empty,explicitSelection(selection)).map(x=>freeze({referenceId:x.referenceId,memberId:x.memberId})));
const rhythmPairs=(doc,selection)=>freeze(collectionSelectedLevels(asReferenceCollection(doc.rhythm),{selection:explicitSelection(selection)}).flatMap(x=>x.levelIds.map(levelId=>freeze({gridId:x.gridId,levelId}))));
const pk=x=>x.referenceId+':'+x.memberId,rk=x=>x.gridId+':'+x.levelId;
function filterPairs(old,all,key){const keys=new Set(all.map(key));return freeze(old.filter(x=>keys.has(key(x))));}
function same(a,b){return JSON.stringify(a)===JSON.stringify(b);}
function initialSettings(doc){
 return freeze({snapSource:'off',pitchVisible:pitchPairs(doc,'all'),pitchTargets:pitchPairs(doc,'none'),
  rhythmTargets:rhythmPairs(doc,'all'),rhythmVisible:rhythmPairs(doc,'all'),rhythmClick:rhythmPairs(doc,'all')});
}
function reconcile(settings,doc,{load=false}={}){
 // Intersect qualified selections with available members; never replace an
 // empty target set with all. Whole-document replacement turns snapping off.
 const p=pitchPairs(doc,'all'),r=rhythmPairs(doc,'all');
 return freeze({...(!load&&settings.trackRootHz?{trackRootHz:settings.trackRootHz}:{}),snapSource:load?'off':settings.snapSource,
  pitchVisible:filterPairs(settings.pitchVisible,p,pk),pitchTargets:filterPairs(settings.pitchTargets,p,pk),
  rhythmTargets:filterPairs(settings.rhythmTargets,r,rk),rhythmVisible:filterPairs(settings.rhythmVisible,r,rk),rhythmClick:filterPairs(settings.rhythmClick,r,rk)});
}
export function createPitchWorkstationSession(initial,{initiallyDirty=false,limit=64,onChange=()=>{},onEffectError=()=>{}}={}){
 const session=createPitchDocumentSession(assertPitchDocument(initial),{initiallyDirty,limit});
 if(typeof onChange!=='function'||typeof onEffectError!=='function')fail('TYPE','Expected effect callbacks.');
 let settings=initialSettings(initial),settingsRevision=0,busy=false,newEventHook=null;
 const plans=new WeakMap();
 const snapshot=()=>{const h=session.snapshot();return freeze({...h,settings,settingsRevision,realized:music.realizePitchContourProject(h.value.project)});};
 function guard(fn){if(busy)fail('REENTRANT','Reentrant workstation operation.');busy=true;try{return fn();}finally{busy=false;}}
 function notify(kind,before){const after=snapshot();try{onChange(freeze({kind,before,after}));}catch(e){try{onEffectError(e);}catch{}}return after;}
 function setSettings(next){if(same(next,settings))return false;settings=next;settingsRevision++;return true;}
 function configure(patch){
  return guard(()=>{record(patch,[],['trackRootHz','snapSource','pitchVisible','pitchTargets','rhythmTargets','rhythmVisible','rhythmClick'],'$.settings');
   const before=snapshot(),d=before.value,next={...settings};
   if(Object.hasOwn(patch,'trackRootHz')){
    const hz=patch.trackRootHz;
    if(hz===null)delete next.trackRootHz;
    else if(Number.isFinite(hz)&&hz>=15&&hz<=16000)next.trackRootHz=hz;
    else fail('RANGE','Invalid track root.');
   }
   if(Object.hasOwn(patch,'snapSource')){if(!['off','tonal'].includes(patch.snapSource))fail('TYPE','Unknown pitch snap source.');next.snapSource=patch.snapSource;}
   for(const key of ['pitchVisible','pitchTargets'])if(Object.hasOwn(patch,key))next[key]=pitchPairs(d,patch[key]);
   for(const key of ['rhythmTargets','rhythmVisible','rhythmClick'])if(Object.hasOwn(patch,key))next[key]=rhythmPairs(d,patch[key]);
   const changed=setSettings(freeze(next));if(changed)notify('settings',before);return changed;
  });
 }
 function tokenFor(base,candidate,kind,dependency=null){
  const preview=freeze({kind,document:candidate.document,realized:candidate.realized,details:candidate.details,baseRevision:base.revision});
  plans.set(preview,{base,dependency});return preview;
 }
 function prepare(command){
  return guard(()=>{const base=snapshot(),candidate=prepareNativeEdit(base.value,settings,command);return tokenFor(base,candidate,command.kind);});
 }
 function prepareReference(context,options={}){
  return guard(()=>{const base=snapshot();
   const {dependency,preview,document}=math.withRationalDocumentBudget(()=>math.withSymbolicDocumentBudget(()=>{
    const dependency=music.createPitchDependencyHistory(base.value.project),preview=dependency.plan(context,options);
    const document=preview.project===base.value.project?base.value:createPitchDocument({...base.value,project:preview.project,sound:carrySound(base.value.sound,projectEventIds(preview.project))});
    return {dependency,preview,document};
   }));
   if(document!==base.value&&document.project.context!==base.value.project.context)music.encodePitchContext(document.project.context);
   return tokenFor(base,{document,realized:music.realizePitchContourProject(document.project),details:freeze({report:preview.report,dependencies:preview.dependencies})},'reference',{dependency,preview,continuity:freeze([...(options.retainReferenceIds??[])])});
  });
 }
 function checkPlan(plan){
  const p=plans.get(plan),now=session.snapshot();
  if(!p||p.base.value!==now.value||p.base.revision!==now.revision||p.base.generation!==now.generation||p.base.settingsRevision!==settingsRevision)fail('STALE','Stale or invalid workstation plan.');
  return p;
 }
 function commit(plan,label=plan?.kind){
  return guard(()=>{const p=checkPlan(plan);
   if(typeof label!=='string'||!label.trim())fail('TYPE','Invalid edit label.');
   const before=snapshot(),next=plan.document;
   // Precompute next session settings before any commit. Temporary
   // dependency history is private and discarded; only session owns undo.
   let nextSettings=reconcile(settings,next);
   if(p.dependency){const old=before.value.project.context,now=next.project.context,retain=new Set(p.dependency.continuity),unrelated=new Set();for(const r of old?.collection.references??[]){const found=now?.collection.references.find(x=>x.id===r.id);if(found&&found!==r&&!retain.has(r.id))unrelated.add(r.id);}
    if(unrelated.size)nextSettings=freeze({...nextSettings,pitchVisible:freeze(nextSettings.pitchVisible.filter(x=>!unrelated.has(x.referenceId))),pitchTargets:freeze(nextSettings.pitchTargets.filter(x=>!unrelated.has(x.referenceId)))});
   }
   if(p.dependency){p.dependency.dependency.commit(p.dependency.preview,label);
    if(p.dependency.dependency.snapshot().value!==next.project)fail('INVARIANT','Dependency preview mismatch.');
   }else if(next.project.context!==before.value.project.context)fail('INVARIANT','Context changes require reference transaction.');
   // New notes join the active track and take its instrument in the same step.
   let committed=next;
   if(newEventHook&&plan.kind!=='duplicate'){const adjusted=newEventHook(before.value,next);if(adjusted){if(adjusted.project!==next.project)fail('INVARIANT','Track defaults cannot change music.');committed=adjusted;}}
   const changed=session.edit(()=>committed,label);plans.delete(plan);
   if(changed){setSettings(nextSettings);notify('edit',before);}
   return changed;
  });
 }
 /**
  * Sound transaction (B.05.8b): `transform(sound)` returns the next sound (plain data, or null for
  * none); the project is untouched. One labelled history entry, undone with the musical history.
  */
 function editSound(transform,label='Sound'){
  return guard(()=>{
   if(typeof transform!=='function'||typeof label!=='string'||!label.trim())fail('TYPE','Invalid sound edit.');
   const before=snapshot(),doc=before.value,next=createPitchDocument({...doc,sound:transform(doc.sound)});
   if(next.project!==doc.project||next.rhythm!==doc.rhythm)fail('INVARIANT','Sound edits cannot change music.');
   const changed=session.edit(()=>JSON.stringify(next.sound)===JSON.stringify(doc.sound)?doc:next,label);
   if(changed)notify('edit',before);
   return changed;
  });
 }
 /**
  * Guide display styles (the optional `guides` section). Music, rhythm,
  * tuning and sound are untouched; one labelled history entry.
  */
 function editGuides(transform,label='Guides'){
  return guard(()=>{
   if(typeof transform!=='function'||typeof label!=='string'||!label.trim())fail('TYPE','Invalid guides edit.');
   const before=snapshot(),doc=before.value,next=createPitchDocument({...doc,guides:transform(doc.guides)});
   if(JSON.stringify(next.guides)===JSON.stringify(doc.guides))return false;
   const changed=session.edit(()=>next,label);
   if(changed)notify('edit',before);
   return changed;
  });
 }
 /** Track list, names and defaults (the optional `tracks` section); one labelled history entry. */
 function editTracks(transform,label='Tracks',soundTransform=null){
  return guard(()=>{
   if(typeof transform!=='function'||typeof label!=='string'||!label.trim())fail('TYPE','Invalid tracks edit.');
   const before=snapshot(),doc=before.value,next=createPitchDocument({...doc,tracks:transform(doc.tracks),sound:soundTransform?soundTransform(doc.sound):doc.sound});
   if(JSON.stringify(next.tracks)===JSON.stringify(doc.tracks)&&JSON.stringify(next.sound)===JSON.stringify(doc.sound))return false;
   const changed=session.edit(()=>next,label);
   if(changed)notify('edit',before);
   return changed;
  });
 }
 /** (before, next) => adjusted document or null; runs on every music commit. */
 function onNewEvents(hook){if(hook!==null&&typeof hook!=='function')fail('TYPE','Expected a function.');newEventHook=hook;}
 function cancel(plan){return guard(()=>plans.delete(plan));}
 function step(direction){
  return guard(()=>{const before=snapshot();if(!session[direction]())return false;
   setSettings(reconcile(settings,session.snapshot().value));notify(direction,before);return true;});
 }
 function commitLoad(candidate,options){
  return guard(()=>{const before=snapshot();
   const after=session.commitLoad(candidate,options);setSettings(reconcile(settings,after.value,{load:true}));return notify('load',before);});
 }
 function completeSave(token,options){
  return guard(()=>{const before=snapshot(),done=session.completeSave(token,options);if(done)notify('save',before);return done;});
 }
 function guides(min,max,limit=128){
  const d=session.snapshot().value,c=d.project.context;
  if(!c)return freeze({guides:freeze([]),dense:false});
  const view=createPitchAdapter(trackCollection(c.collection,settings.trackRootHz),{visible:settings.pitchVisible,targets:settings.pitchTargets,snapEnabled:settings.snapSource==='tonal'});
  const tonal=projectAdapterGuides(view,min,max,limit);
  return freeze({...tonal,guides:freeze(tonal.guides.map(g=>stableGroups(g,c)))});
 }
 function snap(pitch,min,max){if(settings.snapSource==='off')return null;return snapGuide(session.snapshot().value,settings,pitch,min,max);}
 return freeze({snapshot,configure,prepare,prepareReference,commit,cancel,editSound,editGuides,editTracks,onNewEvents,guides,snap,
  undo:()=>step('undo'),redo:()=>step('redo'),
  beginLoad:()=>guard(session.beginLoad),prepareLoad:(...a)=>guard(()=>session.prepareLoad(...a)),
  prepareValidatedLoad:(...a)=>guard(()=>session.prepareValidatedLoad(...a)),commitLoad,cancelLoad:t=>guard(()=>session.cancelLoad(t)),
  beginSave:()=>guard(()=>session.beginSave()),completeSave});
}
