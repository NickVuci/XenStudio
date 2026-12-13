import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../../packages/xen-math/index.mjs';
import * as music from '../../../packages/xen-music/index.mjs';
import * as r from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument,encodePitchDocument,decodePitchDocument} from '../pitch-document.mjs';
import {createPitchWorkstationSession} from '../pitch-workstation-session.mjs';
import {createTransactionalRecovery} from '../transactional-recovery.mjs';
import {restorePitchRecovery,queuePitchRecovery} from '../pitch-recovery-session.mjs';
const ratio=(n,d=1n)=>m.normalizeIntervalValue(m.makeRationalExpr(m.BigRational.from(n,d)));
const cents=f=>1200*Math.log2(f),near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' != '+b);
const map=r.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:2,bpm:120,interpolation:'step'}]});
const grid=r.createReferenceGrid({period:2,levels:[{id:'pulse',role:'pulse',steps:['1/3','2/3','1/3','2/3'],accents:null}]});
const collection=r.createReferenceCollection([{id:'g',grid}]);
function context(hz=240,a=ratio(4n,3n),b=ratio(4n,3n)){
 const t=m.createTuningReference({id:'t',rootHz:hz,period:ratio(2n),members:[{id:'a',interval:a},{id:'b',interval:b}]});
 const u=m.createTuningReference({id:'u',rootHz:hz,period:ratio(2n),members:[{id:'a',interval:a}]});
 return m.createPitchIdentityContext([{id:'root',hz},{id:'other',hz}],m.createPitchReferenceCollection([m.createTuningPitchReference('ref',t),m.createTuningPitchReference('second',u)]),
 [{referenceId:'ref',rootId:'root'},{referenceId:'second',rootId:'other'}]);
}
const degree=(memberId='b')=>m.degreePitchIdentity({referenceId:'ref',memberId,periodIndex:-1n});
const abs=(id='free',start=2,pitch=cents(330))=>music.createSecondsEvent({id,start,duration:1,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch},{offsetSeconds:.5,pitch:pitch+100}]});
function fixture(){
 const c=context();
 const e=music.reconstructPitchContour({anchor:'beats',id:'glide',startBeat:'0/1',durationBeats:'2/1',amplitude:.2,pitchAnchor:degree(),knotIndex:1,displacementCents:12.5,
 offsets:[{offsetBeats:'0/1',cents:-300},{offsetBeats:'1/1',cents:0},{offsetBeats:'3/2',cents:150}]},c);
 return createPitchDocument({project:music.createPitchContourProject({context:c,tempoMap:map,events:[e,abs()]}),rhythm:collection});
}
function act(h,command,label=command.kind){const p=h.prepare(command);assert.equal(h.commit(p,label),true);assert.equal(h.snapshot().value,p.document);assert.equal(h.snapshot().realized,p.realized);return p;}
test('native compound moves, exact left/right resize, inspector and gain preserve symbolic contour and shared history',()=>{
 const d=fixture(),h=createPitchWorkstationSession(d),e=d.project.events[0];
 act(h,{kind:'move',ids:['glide'],time:{domain:'beats',delta:'1/3'},deltaCents:17.25});
 let g=h.snapshot().value.project.events[0];assert.equal(g.startBeat,'1/3');assert.equal(g.displacementCents,29.75);
 assert.equal(g.pitchAnchor,e.pitchAnchor);assert.equal(g.knotIndex,1);assert.deepEqual(g.offsets,e.offsets);
 act(h,{kind:'resize',id:'glide',side:'left',edge:'0/1'});
 g=h.snapshot().value.project.events[0];assert.equal(g.durationBeats,'7/3');assert.equal(g.offsets[1].offsetBeats,'7/6');assert.equal(g.offsets[2].offsetBeats,'7/4');
 act(h,{kind:'resize',id:'glide',side:'right',edge:'3/1'});
 g=h.snapshot().value.project.events[0];assert.equal(g.durationBeats,'3/1');assert.equal(g.offsets[1].offsetBeats,'3/2');assert.equal(g.offsets[2].offsetBeats,'9/4');
 const other=h.snapshot().value.project.events[1];
 act(h,{kind:'set-event',id:'glide',start:'1/3',duration:'2/1',amplitude:.4,firstPitch:cents(150)});
 g=h.snapshot().value.project.events[0];assert.equal(g.pitchAnchor,e.pitchAnchor);assert.equal(g.knotIndex,1);assert.equal(g.amplitude,.4);near(music.realizeNativePitchContour(g,h.snapshot().value.project.context).pitchCurve[0].pitch,cents(150));
 assert.equal(h.snapshot().value.project.events[1],other);assert.equal(h.snapshot().revision,4);
 for(let i=0;i<4;i++)assert.equal(h.undo(),true);assert.equal(h.snapshot().value,d);assert.equal(h.snapshot().dirty,false);
 for(let i=0;i<4;i++)assert.equal(h.redo(),true);assert.equal(h.snapshot().value.project.events[0],g);assert.equal(encodePitchDocument(decodePitchDocument(encodePitchDocument(h.snapshot().value))),encodePitchDocument(h.snapshot().value));
});

test('absolute drawing, independent show and target, explicit anchor and common translation',()=>{
 const d=fixture(),h=createPitchWorkstationSession(d);
 const s=h.snapshot();assert.equal(h.configure({snapSource:'tonal',pitchVisible:'none',pitchTargets:[{referenceId:'ref',memberId:'b'}]}),true);
 assert.equal(h.snapshot().revision,s.revision);assert.equal(h.snapshot().dirty,false);assert.equal(h.guides(cents(100),cents(500)).guides.length,0);
 const p=act(h,{kind:'draw',event:abs('new',4,cents(161)),snap:true});
 const n=p.document.project.events.at(-1);assert.equal(music.isPitchAnchoredContour(n),false);near(n.event.pitchCurve[0].pitch,cents(160));
 const before=music.realizePitchContourProject(p.document.project).events.at(-1);
 act(h,{kind:'bind',id:'new',identity:degree(),knotIndex:0,mode:'preserve'});
 let e=h.snapshot().value.project.events.at(-1);assert.equal(e.pitchAnchor.position.memberId,'b');near(music.realizeNativePitchContour(e,h.snapshot().value.project.context).event.pitchCurve[0].pitch,before.pitchCurve[0].pitch);
 act(h,{kind:'move',ids:['new','glide'],deltaCents:20});
 const beforeQuantize=h.snapshot().value.project;
 const q=act(h,{kind:'quantize-pitch',ids:['new','glide'],anchor:{eventId:'new',knotIndex:0}});
 near(q.details.deltaCents,-20);assert.equal(q.document.project.events[0].pitchAnchor,beforeQuantize.events[0].pitchAnchor);assert.deepEqual(q.document.project.events[0].offsets,beforeQuantize.events[0].offsets);
 assert.throws(()=>h.prepare({kind:'retune-knots',ids:['new']}),/explicit detach/);
 act(h,{kind:'retune-knots',ids:['new'],detach:true});assert.equal(music.isPitchAnchoredContour(h.snapshot().value.project.events.at(-1)),false);
});
test('reference dependencies share undo with musical edits, and equal-Hz roots are distinct guide groups',()=>{
 const d=fixture(),h=createPitchWorkstationSession(d),before=h.snapshot();
 const guide=h.guides(cents(159),cents(161)).guides[0];assert.equal(guide.coincidence,'numeric');assert.equal(guide.exactGroups.length,2);
 assert.equal(guide.members.length,3);
 const next=context(240,ratio(5n,4n),ratio(3n,2n));
 assert.throws(()=>h.prepareReference(next),/continuity/);assert.deepEqual(h.snapshot(),before);
 const plan=h.prepareReference(next,{retainReferenceIds:['ref','second']});
 assert.equal(plan.details.report.length,1);
 assert.equal(h.commit(plan,'Retune'),true);
 assert.equal(h.snapshot().value.project.context,next);near(music.realizeNativePitchContour(h.snapshot().value.project.events[0],next).pitchCurve[1].pitch,cents(180)+12.5);
 act(h,{kind:'transpose',ids:['glide'],interval:ratio(3n,2n),degreePolicy:'to-interval'});
 const t=h.snapshot().value.project.events[0];assert.equal(t.pitchAnchor.kind,'interval');assert.equal(m.intervalValueKey(t.pitchAnchor.interval),m.intervalValueKey(ratio(9n,8n)));
 assert.equal(h.undo(),true);assert.equal(h.snapshot().value,plan.document);assert.equal(h.undo(),true);assert.equal(h.snapshot().value,d);
 assert.equal(h.redo(),true);assert.equal(h.redo(),true);
 const current=h.snapshot().value;
 assert.throws(()=>h.prepareReference(null),/root removal/);
 const detach=h.prepareReference(null,{actions:[{eventId:'glide',kind:'detach'}]});
 assert.deepEqual(detach.realized,music.realizePitchContourProject(current.project));
 assert.equal(h.commit(detach),true);assert.equal(h.snapshot().value.project.context,null);
 assert.equal(h.undo(),true);assert.equal(h.snapshot().value,current);
});
test('native rhythm snapping uses captured exact guide and independent analytic trajectory; tempo changes leave events intact',()=>{
 const h=createPitchWorkstationSession(fixture()),before=h.snapshot().value.project.events[0];
 const p=act(h,{kind:'move-rhythm',ids:['glide'],targetSeconds:2*Math.log(1+1/6),snap:true});
 assert.equal(p.details.guide.beat,'1/3');const g=p.document.project.events[0];assert.equal(g.startBeat,'1/3');assert.deepEqual(g.offsets,before.offsets);assert.equal(g.pitchAnchor,before.pitchAnchor);
 const q=act(h,{kind:'tempo',tempoMap:r.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-period'},{beat:4,bpm:120,interpolation:'step'}]})});
 assert.equal(q.document.project.events[0],g);assert.equal(q.document.project.events[1],p.document.project.events[1]);
 const f=b=>b-b*b/16,realized=music.realizePitchContourProject(q.document.project,{maxErrorCents:.025}).events[0];
 near(realized.start,f(1/3),1e-12);near(realized.duration,f(7/3)-f(1/3),1e-12);
 for(let i=0;i<=2000;i++){const t=realized.duration*i/2000,b=8*(1-Math.sqrt(1-(t+f(1/3))/4))-1/3;near(music.pitchAt(realized,t),cents(160)+12.5-300+300*Math.min(b,1.5),.025001);}
 assert.throws(()=>h.prepare({kind:'convert-time',ids:['glide'],anchor:'seconds'}),/not yet verified/);
 assert.throws(()=>h.prepare({kind:'move',ids:['glide','free'],time:{domain:'seconds',delta:1}}),/same temporal-anchor/);
});
test('stale, forged, consumed, canceled and cross-session plans; failed candidates do not produce host effects',()=>{
 let effects=0;const d=fixture(),h=createPitchWorkstationSession(d,{onChange:()=>effects++}),other=createPitchWorkstationSession(d);
 const op={kind:'gain',ids:['glide'],amplitude:.4},p=h.prepare(op),base=h.snapshot();
 assert.equal(effects,0);assert.throws(()=>other.commit(p),{code:'STALE'});assert.throws(()=>h.commit({...p}),{code:'STALE'});
 for(const bad of [{kind:'move',ids:['glide','free'],deltaCents:50000},{kind:'resize',id:'glide',side:'right',edge:'0/1'},{kind:'gain',ids:['glide','glide'],amplitude:.4},{kind:'gain',ids:['free'],amplitude:2},{kind:'draw',event:d.project.events[0]},{kind:'tempo',tempoMap:null},{kind:'move',ids:['glide'],time:{domain:'beats',delta:'1/'+'9'.repeat(2000)}},{kind:'gain',ids:['free'],amplitude:.1,context:null}])assert.throws(()=>h.prepare(bad));
 assert.deepEqual(h.snapshot(),base);assert.equal(effects,0);
 assert.equal(h.configure({pitchVisible:'none'}),true);assert.throws(()=>h.commit(p),{code:'STALE'});
 const fresh=h.prepare(op),same=h.prepare({kind:'move',ids:['free'],deltaCents:0});
 assert.equal(h.commit(same),false);assert.throws(()=>h.commit(same),{code:'STALE'});
 assert.equal(h.commit(fresh),true);assert.throws(()=>h.commit(fresh),{code:'STALE'});
 const aba=h.prepare(op);h.undo();h.redo();assert.throws(()=>h.commit(aba),{code:'STALE'});
 const cancel=h.prepare(op);assert.equal(h.cancel(cancel),true);assert.throws(()=>h.commit(cancel),{code:'STALE'});
 const loading=h.prepare(op),token=h.beginLoad();assert.throws(()=>h.commit(loading),{code:'STALE'});
 const dirty=h.snapshot();assert.throws(()=>h.prepareLoad(token,'{'));assert.equal(h.snapshot().value,dirty.value);
 const c=h.prepareLoad(token,encodePitchDocument(d));assert.throws(()=>h.commitLoad(c),{code:'DIRTY'});assert.equal(h.snapshot().value,dirty.value);
 assert.equal(h.commitLoad(c,{discardDirty:true}).canUndo,false);assert.equal(h.snapshot().dirty,false);
 assert.equal(h.snapshot().settings.pitchVisible.length,0);
 assert.equal('edit' in h,false);
});
test('single history randomized oracle across native commands, reference transactions, loads and saves',()=>{
 const initial=fixture(),h=createPitchWorkstationSession(initial,{limit:64});
 let current={amp:.2,hz:240},past=[],future=[],baseline=current,rev=0,seed=0x603;
 const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed>>>8)%n;};
 for(let i=0;i<4000;i++){
  const op=random(7);
  if(op<2){
   const next={...current,amp:(1+random(8))/10},changed=next.amp!==current.amp;
   const p=h.prepare({kind:'gain',ids:['glide'],amplitude:next.amp});assert.equal(h.commit(p),changed);
   if(changed){past.push(current);if(past.length>64)past.shift();current=next;future=[];rev++;}
  }else if(op===2){
   const hz=current.hz===240?220:240,ctx=context(hz),p=h.prepareReference(ctx,{retainReferenceIds:['ref','second']});
   assert.equal(h.commit(p),true);past.push(current);if(past.length>64)past.shift();current={...current,hz};future=[];rev++;
  }else if(op===3){assert.equal(h.undo(),past.length>0);if(past.length){future.push(current);current=past.pop();rev++;}}
  else if(op===4){assert.equal(h.redo(),future.length>0);if(future.length){past.push(current);current=future.pop();rev++;}}
  else if(op===5){const t=h.beginSave();assert.equal(h.completeSave(t,{success:true}),true);baseline=current;}
  else{const t=h.beginLoad(),c=h.prepareValidatedLoad(t,initial);h.commitLoad(c,{discardDirty:true});current={amp:.2,hz:240};baseline=current;past=[];future=[];rev++;}
  const s=h.snapshot();assert.equal(s.revision,rev);assert.equal(s.value.project.events[0].amplitude,current.amp);assert.equal(s.value.project.context.roots[0].hz,current.hz);assert.equal(s.dirty,current!==baseline);assert.equal(s.canUndo,past.length>0);assert.equal(s.canRedo,future.length>0);
 }
});
test('coordinator interoperates with headless recovery, preserving native state and save preference',async()=>{
 let raw=null;const store={read:async()=>raw,compareAndSwap:async(a,b)=>{if(raw!==a)return false;raw=b;return true;}};
 const h=createPitchWorkstationSession(fixture()),recovery=await createTransactionalRecovery({store,nonce:()=>String(Math.random()),now:()=>42});
 act(h,{kind:'move',ids:['glide'],deltaCents:15});queuePitchRecovery(h,recovery);assert.equal(await recovery.flush(),true);
 const reopened=await createTransactionalRecovery({store,nonce:()=>String(Math.random()),now:()=>43}),next=createPitchWorkstationSession(fixture());
 const out=await restorePitchRecovery(next,reopened,'current');assert.equal(out.acknowledged,true);assert.equal(next.snapshot().dirty,true);assert.equal(next.snapshot().canUndo,false);
 assert.equal(encodePitchDocument(next.snapshot().value),encodePitchDocument(h.snapshot().value));
});

test('seconds group translation, exact guide selection and unrelated settings changes remain atomic',()=>{
 const d=fixture(),h=createPitchWorkstationSession(d);
 act(h,{kind:'draw',event:abs('extra',3.25)});
 const move=act(h,{kind:'move',ids:['free','extra'],time:{domain:'seconds',delta:.1}});
 near(move.document.project.events[1].event.start,2.1,1e-14);near(move.document.project.events[2].event.start,3.35,1e-14);
 const free=move.document.project.events[1],fixed=free.event.start+free.event.duration;
 const resized=act(h,{kind:'resize',id:'free',side:'left',edge:2.25}).document.project.events[1];
 assert.equal(resized.event.start+resized.event.duration,fixed);near(resized.event.pitchCurve[1].offsetSeconds,resized.event.duration/2);
 assert.throws(()=>h.prepare({kind:'tempo',tempoMap:{...map,startSeconds:'1/'+'9'.repeat(2000)}}),{code:'INTEGER'});
 assert.throws(()=>h.configure({pitchTargets:undefined}),{code:'TYPE'});
 const p=h.prepare({kind:'move-rhythm',ids:['glide'],targetSeconds:0,snap:false});assert.equal(h.commit(p),false);
 h.configure({pitchTargets:[{referenceId:'ref',memberId:'b'}],snapSource:'tonal'});
 const c=h.snapshot().value.project.context,newContext=m.createPitchIdentityContext(c.roots,m.createPitchReferenceCollection([c.collection.references[1]]),[c.bindings[1]]);
 const removal=h.prepareReference(newContext,{actions:[{eventId:'glide',kind:'reassign',identity:m.intervalPitchIdentity('other',ratio(2n,3n)),mode:'preserve'}]});
 assert.equal(h.commit(removal),true);assert.equal(h.snapshot().settings.pitchTargets.length,0);
 assert.equal(h.undo(),true);assert.equal(h.snapshot().settings.pitchTargets.length,0);
 assert.throws(()=>h.prepare({kind:'quantize-pitch',ids:['free'],anchor:{eventId:'free',knotIndex:0}}),/no eligible/);
});

test('new empty project starts without pitch guides; adding a reference keeps one save format; effect failures separate from commit',()=>{
 const empty=createPitchDocument({project:music.createPitchContourProject({events:[]})});
 let effects=0,errors=0;const h=createPitchWorkstationSession(empty,{onChange:()=>{effects++;throw Error('host effect');},onEffectError:()=>errors++});
 assert.equal(h.snapshot().settings.snapSource,'off');assert.equal(h.guides(cents(100),cents(500)).guides.length,0);
 assert.throws(()=>h.prepare({kind:'draw',event:abs('\ud800',0)}),{code:'STRING'});
 assert.equal(effects,0);
 act(h,{kind:'draw',event:abs('free',0,cents(222))});
 assert.equal(effects,1);assert.equal(errors,1);near(h.snapshot().value.project.events[0].event.pitchCurve[0].pitch,cents(222));
 const save=h.beginSave();assert.equal(JSON.parse(save.text).format,'xen-workstation-project-v1');
 assert.equal(h.completeSave(save,{success:true}),true);assert.equal(h.snapshot().dirty,false);
 const plan=h.prepareReference(context());assert.equal(h.commit(plan),true);
 const withContext=h.beginSave();assert.equal(JSON.parse(withContext.text).format,'xen-workstation-project-v1');
 assert.equal(encodePitchDocument(decodePitchDocument(withContext.text)),withContext.text);
 assert.equal(h.completeSave(withContext,{success:true}),true);assert.equal(h.snapshot().dirty,false);
});
test('identical tempo map or rhythm replacement is a no-op: no history, revision or host effect',()=>{
 let effects=0;const h=createPitchWorkstationSession(fixture(),{onChange:()=>effects++}),before=h.snapshot();
 const same={kind:'tempo',tempoMap:r.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:2,bpm:120,interpolation:'step'}]})};
 const grid2=r.createReferenceCollection([{id:'g',grid:r.createReferenceGrid({period:2,levels:[{id:'pulse',role:'pulse',steps:['1/3','2/3','1/3','2/3'],accents:null}]})}]);
 for(const op of [same,{kind:'rhythm',rhythm:grid2}]){const p=h.prepare(op);assert.equal(p.document,before.value);assert.equal(h.commit(p),false);}
 assert.equal(h.snapshot().revision,before.revision);assert.equal(h.snapshot().canUndo,false);assert.equal(effects,0);
 act(h,{kind:'tempo',tempoMap:r.createTempoMap({points:[{beat:0,bpm:90,interpolation:'linear-bpm'},{beat:2,bpm:120,interpolation:'step'}]})});
 assert.equal(h.snapshot().canUndo,true);assert.equal(effects,1);assert.deepEqual(h.snapshot().value.project.events,before.value.project.events);
});
