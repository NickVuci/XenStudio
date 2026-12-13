import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../../packages/xen-math/index.mjs';
import * as music from '../../../packages/xen-music/index.mjs';
import * as rhythm from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument,encodePitchDocument,decodePitchDocument} from '../pitch-document.mjs';
import {createPitchWorkstationSession} from '../pitch-workstation-session.mjs';
import {proposeTonalContext} from '../tonal-reference.mjs';
import {parseIdentityTarget,nativeIdentityInfo,affectedDependencies,dependencyOptions,describeEventPreview} from '../event-identity.mjs';
const cents=f=>1200*Math.log2(f),near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' != '+b);
const deg=(memberId,referenceId='ji',periodIndex='0')=>({kind:'degree',referenceId,memberId,periodIndex});
const interval=(rootId,interval)=>({kind:'interval',rootId,interval});
const spec=(members,extra={})=>({kind:'ratios',referenceId:'ji',rootId:'R',newRoot:false,period:'2/1',members,...extra});
function fixture(){
 let c=proposeTonalContext(null,{kind:'add-root',rootId:'R',hz:240}).context;
 c=proposeTonalContext(c,{kind:'create',spec:spec('a 1/1\nb 5/4\nc 10/8')}).context;
 c=proposeTonalContext(c,{kind:'create',spec:{...spec('a 1/1\nb 5/4'),referenceId:'other',newRoot:true,rootId:'S',rootHz:240}}).context;
 const tempoMap=rhythm.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:4,bpm:120,interpolation:'step'}]});
 const beat=music.createBeatEvent({anchor:'beats',id:'glide',startBeat:'1/3',durationBeats:'2/1',amplitude:.2,pitchCurve:[{offsetBeats:'0/1',pitch:cents(220)},{offsetBeats:'2/3',pitch:cents(275)},{offsetBeats:'3/2',pitch:cents(330)}]});
 const sec=music.createSecondsEvent({id:'free',start:2,duration:1,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:cents(300)},{offsetSeconds:.5,pitch:cents(320)}]});
 return createPitchDocument({project:music.createPitchContourProject({context:c,tempoMap,events:[beat,sec]}),rhythm:rhythm.createReferenceCollection([{id:'main',grid:rhythm.createReferenceGrid({period:2,levels:[{id:'pulse',role:'pulse',steps:['1/3','2/3','1/3','2/3']}]})}])});
}
const ctx=h=>h.snapshot().value.project.context;
const act=(h,op)=>{const p=h.prepare(op);assert.equal(h.commit(p),true);return p;};
function bind(h,id,target,knotIndex=0,mode='preserve'){return act(h,{kind:'bind',id,identity:parseIdentityTarget(ctx(h),target),knotIndex,mode});}
function plan(h,proposal,choices){return h.prepareReference(proposal.context,dependencyOptions(h.snapshot().value.project,proposal,choices));}
const wire=h=>encodePitchDocument(h.snapshot().value);
const realized=(h,id)=>h.snapshot().realized.events.find(e=>e.id===id);
const checkNative=(e,old,context,shift=0)=>{
 const a=music.realizeNativePitchContour(e,context),n=a.anchor==='seconds'?a.event:a,prior=old.anchor==='seconds'?old.event:old;
 assert.equal(a.anchor,old.anchor);assert.equal(n.amplitude,prior.amplitude);
 if(a.anchor==='beats'){assert.equal(n.startBeat,prior.startBeat);assert.equal(n.durationBeats,prior.durationBeats);}
 else{assert.equal(n.start,prior.start);assert.equal(n.duration,prior.duration);}
 assert.equal(n.pitchCurve.length,prior.pitchCurve.length);
 for(let i=0;i<n.pitchCurve.length;i++){
  const coord=a.anchor==='beats'?'offsetBeats':'offsetSeconds';
  assert.equal(n.pitchCurve[i][coord],prior.pitchCurve[i][coord]);near(n.pitchCurve[i].pitch,prior.pitchCurve[i].pitch+shift);
 }
};
test('explicit native middle-knot Preserve and Align, independent logarithmic oracle under nonlinear tempo',()=>{
 for(const mode of ['preserve','align']){
  const doc=fixture(),h=createPitchWorkstationSession(doc),old=doc.project.events[0];
  const before=h.snapshot(),target=parseIdentityTarget(ctx(h),deg('c')),p=h.prepare({kind:'bind',id:'glide',identity:target,knotIndex:1,mode});
  const e=p.document.project.events[0],delta=mode==='align'?cents(300/275):0;
  assert.equal(e.knotIndex,1);assert.equal(e.offsets[1].cents,0);
  near(e.displacementCents,mode==='align'?0:cents(275/300));
  checkNative(e,old,ctx(h),delta);assert.equal(p.document.project.events[1],doc.project.events[1]);
  assert.equal(h.snapshot().value,doc);
  const report=describeEventPreview(before,p,['glide'])[0];near(report.deltaCents,delta);assert.equal(report.durationDelta,0);
  assert.equal(h.commit(p),true);assert.equal(h.snapshot().realized,p.realized);
  const after=realized(h,'glide');near(after.start,4*Math.log(1+(1/3)/4));
  for(const k of after.pitchCurve){
   const b=4*Math.expm1((after.start+k.offsetSeconds)/4)-1/3;
   const expected=b<=2/3?cents(220)+(cents(275/220))*Math.max(0,b)/(2/3):b<=1.5?cents(275)+cents(330/275)*(b-2/3)/(5/6):cents(330);
   near(k.pitch,expected+delta,.025001);
  }
  assert.equal(encodePitchDocument(decodePitchDocument(wire(h))),wire(h));
  assert.equal(h.undo(),true);assert.equal(h.snapshot().value,doc);assert.equal(h.redo(),true);
 }
});
test('exact aliases remain separately selectable, distinct roots are not equivalent, reassign and detach preserve native timing',()=>{
 const doc=fixture(),h=createPitchWorkstationSession(doc);
 bind(h,'glide',deg('b'),1);const old=h.snapshot().value.project.events[0],absolute=music.detachPitchContour(old,ctx(h));
 const alias=parseIdentityTarget(ctx(h),deg('c'));
 assert.equal(m.compareMusicalPitchExact(ctx(h),old.pitchAnchor,alias),true);
 const other=parseIdentityTarget(ctx(h),deg('b','other'));
 assert.equal(m.compareMusicalPitchExact(ctx(h),alias,other),null);
 act(h,{kind:'reassign',id:'glide',identity:alias,mode:'preserve'});
 assert.equal(h.snapshot().value.project.events[0].pitchAnchor.position.memberId,'c');
 const no=h.prepare({kind:'reassign',id:'glide',identity:parseIdentityTarget(ctx(h),deg('c')),mode:'follow'});
 assert.equal(h.commit(no),false);
 act(h,{kind:'reassign',id:'glide',identity:other,mode:'follow'});
 checkNative(h.snapshot().value.project.events[0],absolute,ctx(h));
 bind(h,'free',interval('R','3/2'),0,'preserve');
 const both=h.snapshot().value.project.events.map(e=>music.detachPitchContour(e,ctx(h)));
 act(h,{kind:'detach',ids:['glide','free']});
 assert.deepEqual(h.snapshot().value.project.events,both);
 assert.equal(h.snapshot().value.rhythm,doc.rhythm);
 assert.equal(h.undo(),true);assert.equal(h.snapshot().value.project.events.filter(music.isPitchAnchoredContour).length,2);
});
test('shared root preserve/follow/detach and atomic removal require complete choices',()=>{
 const h=createPitchWorkstationSession(fixture());
 bind(h,'glide',deg('c'),1);bind(h,'free',interval('R','5/4'));
 const original=h.snapshot().value,old=wire(h),before=original.project.events.map(e=>music.detachPitchContour(e,ctx(h)));
 const p=proposeTonalContext(ctx(h),{kind:'root-hz',rootId:'R',hz:260});
 assert.deepEqual(affectedDependencies(original.project,p).map(x=>x.eventId),['glide','free']);
 assert.throws(()=>plan(h,p,[{eventId:'glide',kind:'retain',mode:'preserve'}]),/every affected/);
 const choices=[{eventId:'glide',kind:'retain',mode:'preserve'},{eventId:'free',kind:'retain',mode:'follow'}];
 const preview=plan(h,p,choices);assert.equal(wire(h),old);
 checkNative(preview.document.project.events[0],before[0],p.context);
 checkNative(preview.document.project.events[1],before[1],p.context,cents(260/240));
 assert.equal(h.commit(preview),true);
 const remove=proposeTonalContext(ctx(h),{kind:'remove-root-and-references',rootId:'R'});
 assert.throws(()=>plan(h,remove,choices),/Cannot retain/);
 const removal=plan(h,remove,[{eventId:'glide',kind:'reassign',mode:'preserve',target:deg('b','other')},{eventId:'free',kind:'detach'}]);
 assert.equal(h.commit(removal),true);assert.deepEqual(ctx(h).roots.map(r=>r.id),['S']);
 assert.equal(h.snapshot().value.project.events[0].pitchAnchor.position.referenceId,'other');assert.equal(music.isPitchAnchoredContour(h.snapshot().value.project.events[1]),false);
 assert.equal(h.undo(),true);assert.equal(ctx(h).roots.length,2);assert.equal(h.undo(),true);assert.equal(wire(h),old);
});
test('explicit nominal continuity separates coincident degrees; replacement without continuity clears selections and needs mapping',()=>{
 const h=createPitchWorkstationSession(fixture());bind(h,'glide',deg('b'),1,'align');bind(h,'free',deg('c'),0,'align');
 h.configure({pitchVisible:'all',pitchTargets:'all',snapSource:'tonal'});
 const orig=h.snapshot().value;
 const split=proposeTonalContext(ctx(h),{kind:'replace',spec:spec('a 1/1\nb 5/4\nc 4/3'),continuity:true});
 const follow=[{eventId:'glide',kind:'retain',mode:'follow'},{eventId:'free',kind:'retain',mode:'follow'}];
 const p=plan(h,split,follow);assert.equal(h.commit(p),true);
 near(realized(h,'glide').pitchCurve[0].pitch,orig.project.events[0].offsets[0].cents+cents(300));
 near(nativeIdentityInfo(h.snapshot().value.project.events[1],ctx(h)).anchorHz,320);
 const unrelated=proposeTonalContext(ctx(h),{kind:'replace',spec:spec('a 1/1\nb 6/5\nc 5/4'),continuity:false});
 assert.throws(()=>plan(h,unrelated,follow),/Cannot retain/);
 const mapped=plan(h,unrelated,[{eventId:'glide',kind:'reassign',mode:'preserve',target:deg('b')},{eventId:'free',kind:'reassign',mode:'follow',target:deg('c')}]);
 assert.equal(h.commit(mapped),true);
 assert.equal(h.snapshot().settings.pitchTargets.some(x=>x.referenceId==='ji'),false);
 assert.equal(encodePitchDocument(decodePitchDocument(wire(h))),wire(h));
 assert.equal(h.undo(),true);assert.equal(h.snapshot().settings.pitchTargets.some(x=>x.referenceId==='ji'),false);
});
test('stale plans, invalid targets, finite nonzero positions and missing dependencies fail without mutation',()=>{
 const h=createPitchWorkstationSession(fixture()),d=h.snapshot().value,old=wire(h);
 for(const target of [deg('missing'),deg('b','ji','1000001'),interval('missing','3/2'),interval('R','0'),deg('b','ji','01')])assert.throws(()=>parseIdentityTarget(ctx(h),target));
 assert.throws(()=>h.prepare({kind:'bind',id:'glide',identity:parseIdentityTarget(ctx(h),deg('b')),knotIndex:99,mode:'preserve'}),/anchor knot/);
 const p=h.prepare({kind:'bind',id:'glide',identity:parseIdentityTarget(ctx(h),deg('b')),knotIndex:1,mode:'preserve'});
 h.configure({pitchTargets:'all'});assert.throws(()=>h.commit(p),{code:'STALE'});assert.equal(wire(h),old);assert.equal(h.snapshot().value,d);
 bind(h,'glide',deg('b'),1);
 const finite=proposeTonalContext(ctx(h),{kind:'replace',spec:spec('a 1/1\nb 5/4',{period:''}),continuity:true});
 assert.throws(()=>parseIdentityTarget(finite.context,deg('b','ji','1')),/finite/);
 const preview=plan(h,finite,[{eventId:'glide',kind:'retain',mode:'preserve'}]);assert.equal(h.cancel(preview),true);assert.throws(()=>h.commit(preview),{code:'STALE'});
});

test('dependency choice validation rejects duplicate or forged choices before any mutation and permits exact collapse again',()=>{
 const h=createPitchWorkstationSession(fixture());bind(h,'glide',deg('b'),1,'align');bind(h,'free',deg('c'),0,'align');
 const old=wire(h),revision=h.snapshot().revision;
 const split=proposeTonalContext(ctx(h),{kind:'replace',continuity:true,spec:spec('a 1/1\nb 5/4\nc 4/3')});
 assert.throws(()=>plan(h,split,[{eventId:'glide',kind:'detach'},{eventId:'glide',kind:'detach'}]),/duplicate/);
 assert.throws(()=>plan(h,split,[{eventId:'glide',kind:'retain',mode:'follow'},{eventId:'free',kind:'reassign',mode:'follow',target:deg('absent')}]));
 assert.equal(wire(h),old);assert.equal(h.snapshot().revision,revision);
 const retain=[{eventId:'glide',kind:'retain',mode:'follow'},{eventId:'free',kind:'retain',mode:'follow'}];
 assert.equal(h.commit(plan(h,split,retain)),true);
 const collapse=proposeTonalContext(ctx(h),{kind:'replace',continuity:true,spec:spec('a 1/1\nb 5/4\nc 10/8')});
 assert.equal(h.commit(plan(h,collapse,retain)),true);
 const events=h.snapshot().value.project.events;
 assert.equal(events[0].pitchAnchor.position.memberId,'b');assert.equal(events[1].pitchAnchor.position.memberId,'c');
 assert.equal(m.compareMusicalPitchExact(ctx(h),events[0].pitchAnchor,events[1].pitchAnchor),true);
 assert.equal(wire(h),old);
});
