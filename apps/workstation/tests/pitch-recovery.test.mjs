import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../../packages/xen-math/index.mjs';
import {createPitchContourProject,createSecondsEvent,createBeatEvent,reconstructPitchContour} from '../../../packages/xen-music/index.mjs';
import {createTempoMap,createReferenceGrid,createReferenceCollection} from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument,encodePitchDocument,decodePitchDocument} from '../pitch-document.mjs';
import {createPitchDocumentSession} from '../pitch-document-session.mjs';
import {createTransactionalRecovery} from '../transactional-recovery.mjs';
import {restorePitchRecovery,queuePitchRecovery} from '../pitch-recovery-session.mjs';
const ratio=(n,d=1n)=>m.normalizeIntervalValue(m.makeRationalExpr(m.BigRational.from(n,d)));
function doc(n=0){
 return createPitchDocument({project:createPitchContourProject({events:[createSecondsEvent({id:'a',start:0,duration:1,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:10000+n}]})]})});
}
function mixed(){
 const t=m.createTuningReference({id:'t',rootHz:240,period:ratio(2n),members:[{id:'a',interval:ratio(4n,3n)},{id:'b',interval:ratio(4n,3n)}]});
 const c=m.createPitchIdentityContext([{id:'r',hz:240}],m.createPitchReferenceCollection([m.createTuningPitchReference('ref',t)]),[{referenceId:'ref',rootId:'r'}]);
 const tempoMap=createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:2,bpm:120,interpolation:'step'}]});
 const e=reconstructPitchContour({anchor:'beats',id:'glide',startBeat:'0/1',durationBeats:'2/1',amplitude:.2,pitchAnchor:m.degreePitchIdentity({referenceId:'ref',memberId:'b',periodIndex:-1n}),knotIndex:1,displacementCents:12.5,
 offsets:[{offsetBeats:'0/1',cents:-100},{offsetBeats:'1/1',cents:0}]},c);
 return createPitchDocument({project:createPitchContourProject({context:c,tempoMap,events:[e,...doc().project.events]}),rhythm:createReferenceCollection([{id:'main',grid:createReferenceGrid({period:2,levels:[]})}])});
}
const json=n=>encodePitchDocument(doc(n));
function storeFixture(initial=null){
 let raw=initial,quota=false,permission=false,gate=null;
 return {read:async()=>{if(permission)throw Error('Permission');return raw;},
  async compareAndSwap(expected,next){if(gate){const g=gate;gate=null;await g.promise;}if(quota)throw Object.assign(Error('quota'),{name:'QuotaExceededError'});if(raw!==expected)return false;raw=next;return true;},
  raw:()=>raw,inject:v=>{raw=v;},quota:v=>{quota=v;},permission:v=>{permission=v;},
  pause(){let resolve;const promise=new Promise(r=>{resolve=r;});gate={promise};return resolve;}};
}
let serial=0;
const open=store=>createTransactionalRecovery({store,nonce:()=>String(++serial),now:()=>42});
test('complete load is atomic; failed parse, dirty rejection, stale request, ABA and forged plans preserve state/effects',()=>{
 let effects=0;const initial=doc(),h=createPitchDocumentSession(initial,{onReplace:()=>effects++});
 h.edit(()=>doc(1));h.edit(()=>doc(2));h.undo();const before=h.snapshot();
 const bad=h.beginLoad();assert.throws(()=>h.prepareLoad(bad,'{'));assert.deepEqual(h.snapshot().value,before.value);assert.equal(h.snapshot().canRedo,true);assert.equal(effects,0);
 const token=h.beginLoad(),candidate=h.prepareLoad(token,encodePitchDocument(mixed()));
 assert.throws(()=>h.commitLoad(candidate),/dirty/i);assert.equal(effects,0);assert.equal(h.snapshot().canRedo,true);
 assert.throws(()=>h.commitLoad({...candidate},{discardDirty:true}),/stale/i);
 h.redo();h.undo();assert.throws(()=>h.commitLoad(candidate,{discardDirty:true}),/stale/i);
 const t1=h.beginLoad(),t2=h.beginLoad();assert.throws(()=>h.prepareLoad(t1,json(3)),/stale/i);
 const next=h.prepareLoad(t2,encodePitchDocument(mixed()),{dirty:true}),after=h.commitLoad(next,{discardDirty:true});
 assert.equal(effects,1);assert.equal(after.dirty,true);assert.equal(after.canUndo,false);assert.equal(after.canRedo,false);
 assert.equal(after.value.project.events[0].pitchAnchor.position.memberId,'b');assert.ok(after.value.rhythm);
 assert.throws(()=>h.commitLoad(next,{discardDirty:true}),/stale/i);
 const t=h.beginLoad();assert.equal(h.cancelLoad(t),true);assert.throws(()=>h.prepareLoad(t,json(4)),/stale/i);
});
test('save baseline is revision-checked; failed requests and stale saves do not clear dirty',()=>{
 const h=createPitchDocumentSession(doc(0));h.edit(()=>doc(1));
 let s=h.beginSave();assert.equal(JSON.parse(s.text).format,'xen-workstation-project-v1');assert.equal(h.completeSave(s),false);assert.equal(h.snapshot().dirty,true);
 s=h.beginSave();h.edit(()=>doc(2));h.undo();assert.equal(h.completeSave(s,{success:true}),false);assert.equal(h.snapshot().dirty,true);
 s=h.beginSave();assert.equal(h.completeSave(s,{success:true}),true);assert.equal(h.snapshot().dirty,false);
 assert.equal(h.completeSave(s,{success:true}),false);
 h.edit(()=>mixed());assert.equal(decodePitchDocument(h.beginSave().text).project.events[0].pitchAnchor.position.memberId,'b');
 assert.throws(()=>h.edit(()=>{h.beginLoad();return doc();}),/reentrant/i);
});
test('seeded independent document history state-machine comparison',()=>{
 const values=Array.from({length:12},(_,i)=>doc(i)),h=createPitchDocumentSession(values[0],{limit:64});
 let current=0,baseline=0,past=[],future=[],revision=0,seed=123456;
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
 for(let i=0;i<4000;i++){
  const op=(rand()>>>16)%6,n=(rand()>>>16)%values.length;
  if(op===0){const changed=n!==current;assert.equal(h.edit(()=>values[n]),changed);if(changed){past.push(current);if(past.length>64)past.shift();current=n;future=[];revision++;}}
  else if(op===1){assert.equal(h.undo(),past.length>0);if(past.length){future.push(current);current=past.pop();revision++;}}
  else if(op===2){assert.equal(h.redo(),future.length>0);if(future.length){past.push(current);current=future.pop();revision++;}}
  else if(op===3){const s=h.beginSave();assert.equal(h.completeSave(s,{success:true}),true);baseline=current;}
  else if(op===4){const t=h.beginLoad(),c=h.prepareValidatedLoad(t,values[n]);h.commitLoad(c,{discardDirty:true});current=baseline=n;past=[];future=[];revision++;}
  else{const t=h.beginLoad();assert.throws(()=>h.prepareLoad(t,'invalid'));assert.equal(h.cancelLoad(t),true);}
  const s=h.snapshot();assert.equal(s.value,values[current]);assert.equal(s.dirty,current!==baseline);assert.equal(s.canUndo,past.length>0);assert.equal(s.canRedo,future.length>0);assert.equal(s.revision,revision);
 }
});
test('transactional CAS prevents concurrent overwrite; generations and previous copy survive reopen/discard',async()=>{
 const store=storeFixture(),a=await open(store),b=await open(store);
 a.queue(doc(1),true);b.queue(doc(2),false);
 const results=await Promise.all([a.flush(),b.flush()]);assert.equal(results.filter(Boolean).length,1);
 const winner=results[0]?a:b,loser=results[0]?b:a;assert.equal(loser.snapshot().conflict,true);
 const first=store.raw();assert.equal(JSON.parse(first).generation,1);
 winner.queue(mixed(),true);assert.equal(await winner.flush(),true);
 assert.equal(JSON.parse(store.raw()).generation,2);assert.ok(JSON.parse(store.raw()).previous);
 const reopened=await open(store);assert.equal(reopened.snapshot().pending,true);reopened.queue(doc(9),false);
 assert.equal(await reopened.flush(),false);
 const ticket=await reopened.read('current');assert.equal(ticket.value.project.events[0].pitchAnchor.position.memberId,'b');
 assert.equal(ticket.dirty,true);const h=createPitchDocumentSession(doc());
 const result=await restorePitchRecovery(h,reopened,'current');assert.equal(result.restored,true);assert.equal(result.acknowledged,true);
 assert.equal(h.snapshot().dirty,true);assert.equal(reopened.snapshot().pending,false);
 assert.equal(JSON.parse(store.raw()).generation,3);
 const restoredBytes=store.raw();assert.equal(await reopened.flush(),false);assert.equal(store.raw(),restoredBytes);
 const next=await open(store),stale=await open(store);
 assert.equal(await next.discard({confirmed:false}),false);assert.equal(await next.discard({confirmed:true}),true);
 assert.equal(JSON.parse(store.raw()).generation,4);assert.equal(JSON.parse(store.raw()).current,null);
 assert.equal(await stale.discard({confirmed:true}),false);assert.equal(stale.snapshot().conflict,true);
});
test('quota and corrupt entries retain prior bytes, previous recovery can be explicitly promoted',async()=>{
 const store=storeFixture(),a=await open(store);
 a.queue(doc(1),true);await a.flush();a.queue(doc(2),true);await a.flush();
 const good=store.raw();store.quota(true);a.queue(doc(3),true);assert.equal(await a.flush(),false);assert.equal(store.raw(),good);
 store.quota(false);assert.equal(await a.flush(),true);assert.equal(JSON.parse(store.raw()).generation,3);
 const corrupt=JSON.parse(store.raw());corrupt.current.document='not JSON';store.inject(JSON.stringify(corrupt));
 const b=await open(store),before=store.raw();await assert.rejects(b.read('current'));assert.equal(store.raw(),before);
 assert.equal((await b.rawCopies()).indexed,before);
 const h=createPitchDocumentSession(doc(9),{initiallyDirty:true});
 await assert.rejects(restorePitchRecovery(h,b,'previous'),/dirty/i);assert.equal(store.raw(),before);assert.equal(h.snapshot().value.project.events[0].event.pitchCurve[0].pitch,10009);
 const result=await restorePitchRecovery(h,b,'previous',{discardDirty:true});assert.equal(result.acknowledged,true);assert.equal(h.snapshot().value.project.events[0].event.pitchCurve[0].pitch,10002);
 const malformed='{"generation":1,"generation":2}';store.inject(malformed);
 const c=await open(store);assert.equal(c.snapshot().corrupt,true);c.queue(doc(),false);assert.equal(await c.flush(),false);assert.equal(store.raw(),malformed);
 assert.equal(await c.discard({confirmed:true}),true);assert.equal(JSON.parse(store.raw()).current,null);
});
test('queue during in-flight write keeps newer snapshot; stale async restore cannot replace edited document',async()=>{
 const store=storeFixture(),a=await open(store);const release=store.pause();a.queue(doc(1),true);
 const flush=a.flush();await new Promise(r=>setImmediate(r));a.queue(doc(2),true);release();
 assert.equal(await flush,true);assert.equal(a.snapshot().state,'pending');assert.equal(await a.flush(),true);
 const b=await open(store),h=createPitchDocumentSession(doc());
 let resolve;const delayed={read:()=>new Promise(r=>{resolve=r;}),acknowledge:()=>{throw Error('must not acknowledge');}};
 const restoring=restorePitchRecovery(h,delayed,'current');h.edit(()=>doc(5));resolve(await b.read('current'));
 await assert.rejects(restoring,/stale/i);assert.equal(h.snapshot().value.project.events[0].event.pitchCurve[0].pitch,10005);
 const unavailable=storeFixture();unavailable.permission(true);const c=await open(unavailable);assert.equal(c.snapshot().available,false);c.queue(doc(),true);assert.equal(await c.flush(),false);
});

test('post-commit effect failure is reported without rolling back successful replacement',()=>{
 let errors=0;const h=createPitchDocumentSession(doc(),{onReplace:()=>{throw Error('transport failure');},onEffectError:()=>errors++});
 const t=h.beginLoad(),c=h.prepareLoad(t,json(4));const after=h.commitLoad(c);
 assert.equal(after.value.project.events[0].event.pitchCurve[0].pitch,10004);assert.equal(errors,1);
});
test('acknowledgment conflict never overwrites winning generation or reports durable restore',async()=>{
 const store=storeFixture(),a=await open(store);a.queue(doc(1),true);await a.flush();
 const b=await open(store),h=createPitchDocumentSession(doc(9));
 const wrapper={read:source=>b.read(source),acknowledge:async ticket=>{a.queue(doc(2),true);await a.flush();return b.acknowledge(ticket);}};
 const result=await restorePitchRecovery(h,wrapper,'current');
 assert.equal(result.restored,true);assert.equal(result.acknowledged,false);assert.equal(h.snapshot().value.project.events[0].event.pitchCurve[0].pitch,10001);
 assert.equal(decodePitchDocument(JSON.parse(store.raw()).current.document).project.events[0].event.pitchCurve[0].pitch,10002);
 assert.equal(b.snapshot().conflict,true);
});

test('recovery acknowledgment clears pre-restore queued state but retains edits queued while acknowledgment commits',async()=>{
 const store=storeFixture(),a=await open(store);a.queue(doc(1),true);await a.flush();
 const b=await open(store),h=createPitchDocumentSession(doc(9));
 b.queue(doc(9),true);
 const release=store.pause();
 const restoring=restorePitchRecovery(h,b,'current');
 // Wait for the synchronous validated commit to occur, with CAS still paused.
 for(let i=0;i<20&&h.snapshot().revision===0;i++)await new Promise(r=>setImmediate(r));
 assert.equal(h.snapshot().revision,1);
 h.edit(()=>doc(6));queuePitchRecovery(h,b);release();
 const result=await restoring;assert.equal(result.acknowledged,true);assert.equal(await b.flush(),true);
 const recovered=decodePitchDocument(JSON.parse(store.raw()).current.document);
 assert.equal(recovered.project.events[0].event.pitchCurve[0].pitch,10006);
});

test('overlapping save completions obey request ordering even at identical revision',()=>{
 const h=createPitchDocumentSession(doc(0),{initiallyDirty:true});
 const old=h.beginSave(),newer=h.beginSave();
 assert.equal(h.completeSave(old,{success:true}),false);
 assert.equal(h.snapshot().dirty,true);
 assert.equal(h.completeSave(newer,{success:true}),true);
 assert.equal(h.snapshot().dirty,false);
});
test('discard retains newer queued edits during transaction',async()=>{
 const store=storeFixture(),a=await open(store);a.queue(doc(1),true);await a.flush();
 const b=await open(store),release=store.pause();b.queue(doc(2),true);
 const discarding=b.discard({confirmed:true});
 await new Promise(r=>setImmediate(r));b.queue(doc(3),true);release();
 assert.equal(await discarding,true);assert.equal(await b.flush(),true);
 assert.equal(decodePitchDocument(JSON.parse(store.raw()).current.document).project.events[0].event.pitchCurve[0].pitch,10003);
});
test('save baseline changes during acknowledgment are recovered even without an edit revision',async()=>{
 const store=storeFixture(),a=await open(store);a.queue(doc(1),true);await a.flush();
 const b=await open(store),h=createPitchDocumentSession(doc(9)),release=store.pause();
 const restoring=restorePitchRecovery(h,b,'current');
 for(let i=0;i<20&&h.snapshot().revision===0;i++)await new Promise(r=>setImmediate(r));
 assert.equal(h.snapshot().dirty,true);
 const save=h.beginSave();assert.equal(h.completeSave(save,{success:true}),true);release();
 assert.equal((await restoring).acknowledged,true);assert.equal(await b.flush(),true);
 assert.equal(JSON.parse(store.raw()).current.dirty,false);
});

test('invalid history labels reject before mutating document or history',()=>{
 const h=createPitchDocumentSession(doc()),before=h.snapshot();
 for(const label of [Symbol('bad'),{},'',null]){
  assert.throws(()=>h.edit(()=>doc(1),label),{code:'TYPE'});
  assert.deepEqual(h.snapshot(),before);
 }
 assert.equal(h.edit(()=>doc(1),'Valid edit'),true);assert.equal(h.undo(),true);assert.equal(h.redo(),true);
});

