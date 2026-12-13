// Headless document lifecycle. No DOM or IO.
import {createEditHistory} from '../../packages/xen-music/index.mjs';
import {assertPitchDocument,decodePitchDocument,encodePitchDocument} from './pitch-document.mjs';
const freeze=Object.freeze;
function fail(code,message){const e=new Error(message);e.code=code;throw e;}
export function createPitchDocumentSession(initial,{initiallyDirty=false,limit=64,onReplace=()=>{},onEffectError=()=>{}}={}){
 let history=createEditHistory(assertPitchDocument(initial),{normalize:assertPitchDocument,initiallyDirty,limit});
 let generation=0,revision=0,busy=false,saveGeneration=0;
 const loads=new WeakMap(),candidates=new WeakMap(),saves=new WeakMap();
 const snapshot=()=>freeze({...history.snapshot(),generation,revision});
 function locked(fn){if(busy)fail('REENTRANT','Reentrant document operation.');busy=true;try{return fn();}finally{busy=false;}}
 function changed(fn){return locked(()=>{const result=fn();if(result)revision++;return result;});}
 function beginLoad(){return locked(()=>{const token=freeze({});loads.set(token,{generation:++generation,revision});return token;});}
 function current(base){return base&&base.generation===generation&&base.revision===revision;}
 function requireCurrent(base){if(!current(base))fail('STALE','Stale document replacement.');}
 function prepareValidatedLoad(token,value,{dirty=false}={}){
  return locked(()=>{const base=loads.get(token);requireCurrent(base);
   if(typeof dirty!=='boolean')fail('TYPE','Dirty flag must be Boolean.');
   assertPitchDocument(value);requireCurrent(base);
   const candidate=freeze({value,dirty});candidates.set(candidate,base);loads.delete(token);return candidate;
  });
 }
 function prepareLoad(token,input,options={}){
  requireCurrent(loads.get(token));return prepareValidatedLoad(token,decodePitchDocument(input),options);
 }
 function commitLoad(candidate,{discardDirty=false}={}){
  return locked(()=>{const base=candidates.get(candidate);requireCurrent(base);
   if(history.snapshot().dirty&&discardDirty!==true)fail('DIRTY','Explicit replacement of dirty document required.');
   const before=snapshot();
   // Candidate and fresh history validated before the swap; no effects on failure.
   const next=createEditHistory(candidate.value,{normalize:assertPitchDocument,limit,initiallyDirty:candidate.dirty});
   history=next;revision++;generation++;candidates.delete(candidate);
   const after=snapshot();
   try{onReplace(after,before);}catch(e){try{onEffectError(e);}catch{}}
   return after;
  });
 }
 function cancelLoad(token){return locked(()=>{const base=loads.get(token)??candidates.get(token);if(!current(base))return false;
  loads.delete(token);candidates.delete(token);generation++;return true;});}
 function beginSave(){
  return locked(()=>{const value=history.snapshot().value,text=encodePitchDocument(value);
   const token=freeze({text});saves.set(token,{revision,value,saveGeneration:++saveGeneration});return token;});
 }
 // Caller reports successful export request or confirmed write; not a claim of disk durability.
 function completeSave(token,{success=false}={}){
  return locked(()=>{const base=saves.get(token);saves.delete(token);
   if(!base||success!==true||base.saveGeneration!==saveGeneration||base.revision!==revision||base.value!==history.snapshot().value)return false;
   history.markExported();return true;
  });
 }
 function edit(transform,label='Edit'){
  if(typeof transform!=='function'||typeof label!=='string'||!label.trim())fail('TYPE','Invalid document edit or history label.');
  return changed(()=>history.commit(transform,label));
 }
 return freeze({snapshot,beginLoad,prepareLoad,prepareValidatedLoad,commitLoad,cancelLoad,beginSave,completeSave,edit,
  undo:()=>changed(history.undo),redo:()=>changed(history.redo)});
}
