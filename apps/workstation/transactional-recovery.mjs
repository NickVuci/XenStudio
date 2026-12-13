// Versioned recovery over a transactional store. The previous generation
// stays in the same atomic record.
import {decodePitchDocument,encodePitchDocument,assertPitchDocument} from './pitch-document.mjs';
import {PERSISTENCE_LIMITS,strictParseRecoveryJSON} from '../../packages/xen-music/strict-json.mjs';
export const INDEXED_RECOVERY_FORMAT='xen-recovery-v1';
const maxDocument=PERSISTENCE_LIMITS.bytes,maxRecord=4*maxDocument+8192;
const freeze=Object.freeze;
function fail(code,message){const e=new Error(message);e.code=code;throw e;}
function closed(x,keys){return x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));}
function utf8Size(s){return new TextEncoder().encode(s).byteLength;}
function readEntry(x){
 if(!closed(x,['document','dirty','savedAt'])||typeof x.document!=='string'||x.document.length>maxDocument||
  typeof x.dirty!=='boolean'||!Number.isSafeInteger(x.savedAt)||x.savedAt<0)
  fail('CORRUPT','Invalid recovery entry.');
 return x;
}
function parseRecord(raw){
 if(raw===null)return {format:INDEXED_RECOVERY_FORMAT,generation:0,nonce:null,current:null,previous:null};
 if(typeof raw!=='string'||raw.length>maxRecord)fail('CORRUPT','Invalid or oversized recovery record.');
 let r;try{r=strictParseRecoveryJSON(raw);}catch{fail('CORRUPT','Malformed recovery record.');}
 if(!closed(r,['format','generation','nonce','current','previous'])||r.format!==INDEXED_RECOVERY_FORMAT||
 !Number.isSafeInteger(r.generation)||r.generation<1||typeof r.nonce!=='string'||!r.nonce||r.nonce.length>128)
 fail('CORRUPT','Unsupported or malformed recovery metadata.');
 // Entry decoding is separate: a corrupted current entry must not prevent
 // explicit restoration of a structurally valid previous entry.
 return r;
}
function decodeEntry(entry){
 const e=readEntry(entry);
 return freeze({value:decodePitchDocument(e.document),dirty:e.dirty,savedAt:e.savedAt});
}
function defaultNonce(){return globalThis.crypto.randomUUID();}
// All operations serialized per session, with the underlying store providing
// CAS across independent sessions. Calls return only after transaction commit.
export async function createTransactionalRecovery({store,now=()=>Date.now(),nonce=defaultNonce,onStatus=()=>{}}={}){
 if(!store||typeof store.read!=='function'||typeof store.compareAndSwap!=='function')fail('UNAVAILABLE','Transactional recovery store unavailable.');
 let expected=null,available=true,conflict=false,disposed=false,pending=false,latest=null,tail=Promise.resolve(),state='empty';
 const tokens=new WeakMap();
 function report(s,message){state=s;try{onStatus(freeze({state:s,message}));}catch{}}
 function info(){let r;try{r=parseRecord(expected);}catch{}
  function summary(entry){if(entry==null)return null;try{const e=readEntry(entry);return freeze({savedAt:e.savedAt,dirty:e.dirty});}catch{return freeze({corrupt:true});}}
  return freeze({state,available,conflict,pending,generation:r?.generation??null,current:r?.current!=null,
   previous:r?.previous!=null,corrupt:!r,
   currentInfo:summary(r?.current),previousInfo:summary(r?.previous)});}
 function updatePending(){
  try{const r=parseRecord(expected);pending=r.current!==null||r.previous!==null;}
  catch{pending=true;}
 }
 try{expected=await store.read();updatePending();report(pending?'restore':'empty',pending?'Previous recovery available. Explicit restore or discard required.':'Recovery ready.');}
 catch{available=false;report('unavailable','Recovery unavailable. Export a file manually.');}
 function serialize(fn){
  const run=tail.then(()=>{if(disposed)fail('DISPOSED','Recovery session closed.');return fn();});
  tail=run.catch(()=>{});return run;
 }
 function ensureAvailable(){if(!available)fail('UNAVAILABLE','Recovery unavailable.');if(conflict)fail('CONFLICT','Recovery changed in another session.');}
 function markConflict(){conflict=true;report('conflict','Recovery changed in another session. Export work manually.');}
 async function ensureCurrent(){
  ensureAvailable();
  try{if(await store.read()!==expected){markConflict();fail('CONFLICT','Recovery changed in another session.');}}
  catch(e){if(e?.code==='CONFLICT')throw e;report('error','Recovery read failed. Export a file manually.');throw e;}
 }
 async function write(current,previous,{repair=false}={}){
  await ensureCurrent();
  let r;
  try{r=parseRecord(expected);}catch(e){if(!repair||typeof expected!=='string')throw e;r={generation:0};}
  if(r.generation===Number.MAX_SAFE_INTEGER)fail('LIMIT','Recovery generation exhausted.');
  const id=nonce();if(typeof id!=='string'||!id||id.length>128)fail('TYPE','Invalid recovery nonce.');
  const next=JSON.stringify({format:INDEXED_RECOVERY_FORMAT,generation:r.generation+1,nonce:id,current,previous});
  if(next.length>maxRecord||utf8Size(next)>maxRecord)fail('LIMIT','Recovery record exceeds resource limit.');
  try{
   if(!await store.compareAndSwap(expected,next)){markConflict();return false;}
   expected=next;return true;
  }catch(e){report('error','Recovery write failed (quota or permission). Export a file manually.');throw e;}
 }
 function queue(value,dirty){
  assertPitchDocument(value);if(typeof dirty!=='boolean')fail('TYPE','Invalid recovery snapshot.');
  if(disposed)fail('DISPOSED','Recovery session closed.');
  latest=freeze({value,dirty});if(available&&!pending&&!conflict)report('pending','Recovery write pending.');
 }
 function flush(){return serialize(async()=>{
  if(!available||pending||conflict||!latest)return false;
  const target=latest;try{
   const doc=encodePitchDocument(target.value),savedAt=now();
   if(!Number.isSafeInteger(savedAt)||savedAt<0||utf8Size(doc)>maxDocument)fail('LIMIT','Recovery entry outside limits.');
   const r=parseRecord(expected),entry={document:doc,dirty:target.dirty,savedAt};
   if(!await write(entry,r.current??r.previous))return false;
   if(latest===target)latest=null;report(latest?'pending':'saved',latest?'Newer recovery write pending.':'Recovery saved locally.');return true;
  }catch(e){if(!conflict)report('error','Recovery write failed. Export a file manually.');return false;}
 });}
 // Read a specific source without modifying storage. Only validated restore
 // tickets may be acknowledged. Retain raw corrupt copies for diagnosis.
 function read(source='current'){return serialize(async()=>{
  if(!pending)return null;await ensureCurrent();
  let saved;
  if(['current','previous'].includes(source)){const r=parseRecord(expected);if(r[source]===null)fail('MISSING','Recovery source missing.');saved=decodeEntry(r[source]);}
  else fail('TYPE','Unknown recovery source.');
  const ticket=freeze({...saved,source});tokens.set(ticket,{expected,latest});return ticket;
 });}
 // Acknowledgment happens only after the caller successfully commits the
 // validated document to its session. Promote previous if chosen.
 function acknowledge(ticket){return serialize(async()=>{
  const base=tokens.get(ticket);if(!pending||!base||base.expected!==expected)fail('STALE','Invalid recovery restore ticket.');
  const r=parseRecord(expected),current=r[ticket.source];
  // A restore explicitly chooses one copy; retain a different valid previous
  // copy where possible. Do not retain corrupt entries as the backup.
  let previous=ticket.source==='previous'?r.current:r.previous;
  if(previous!==null){try{decodeEntry(previous);}catch{previous=null;}}
  try{if(!await write(current,previous))return false;}
  catch{return false;}
  tokens.delete(ticket);pending=false;if(latest===base.latest)latest=null;report(latest?'pending':'restored',latest?'Newer recovery write pending.':'Recovery restored; transactional copy retained.');return true;
 });}
 function discard({confirmed=false}={}){return serialize(async()=>{
  if(confirmed!==true||!pending)return false;
  const oldLatest=latest;
  try{if(!await write(null,null,{repair:true}))return false;}
  catch{return false;}
  pending=false;if(latest===oldLatest)latest=null;report(latest?'pending':'empty',latest?'Newer recovery write pending.':'Recovery discarded.');return true;
 });}
 function capturedRawCopies(){return freeze({indexed:typeof expected==='string'?expected:null});}
 function rawCopies(){return serialize(async()=>capturedRawCopies());}
 function externalChange(){return serialize(async()=>{try{await ensureCurrent();return true;}catch{return false;}});}
 function dispose(){disposed=true;}
 return freeze({snapshot:info,queue,flush,read,acknowledge,discard,rawCopies,capturedRawCopies,externalChange,dispose});
}
