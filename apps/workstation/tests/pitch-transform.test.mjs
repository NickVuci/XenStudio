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
import {exactDivisionShift,transformationCommand,transformationReport} from '../pitch-transform.mjs';

const ids=['glide','free'];
const make=()=>{const h=createPitchWorkstationSession(fixture());bind(h,'glide',deg('c'),1,'preserve');return h;};
const transform=(h,draft,selection=ids)=>{const before=h.snapshot(),spec=transformationCommand(before,selection,draft),p=h.prepare(spec.command);return {before,p,spec};};
const nativePair=h=>h.snapshot().value.project.events.map(e=>music.realizeNativePitchContour(e,ctx(h)));
test('mixed native exact interval transposition requires explicit conversion; inverse preserves exact interval root and geometry',()=>{
 const h=make(),d=h.snapshot().value,old=nativePair(h),oldWire=wire(h);
 assert.throws(()=>transform(h,{kind:'interval',interval:'3/2'}),/explicit degree-to-interval/);assert.equal(wire(h),oldWire);
 const {before,p}=transform(h,{kind:'interval',interval:'3/2',convert:true});
 assert.equal(p.document.project.events[0].pitchAnchor.rootId,'R');assert.equal(m.intervalValueKey(p.document.project.events[0].pitchAnchor.interval),'2:-3/1;3:1/1;5:1/1');
 assert.equal(p.document.project.events[0].displacementCents,d.project.events[0].displacementCents);
 assert.deepEqual(p.document.project.events[0].offsets,d.project.events[0].offsets);
 checkNative(p.document.project.events[0],old[0],ctx(h),cents(1.5));checkNative(p.document.project.events[1],old[1],ctx(h),cents(1.5));
 assert.equal(h.snapshot().value,d);for(const row of transformationReport(before,p,ids)){near(row.minShiftCents,cents(1.5));near(row.maxShiftCents,cents(1.5));assert.equal(row.durationDelta,0);}
 assert.equal(h.commit(p),true);assert.equal(h.snapshot().realized,p.realized);
 assert.equal(h.commit(transform(h,{kind:'interval',interval:'2/3'}).p),true);
 assert.equal(m.intervalValueKey(h.snapshot().value.project.events[0].pitchAnchor.interval),'2:-2/1;5:1/1');
 nativePair(h).forEach((e,i)=>checkNative(e,old[i],ctx(h)));
 assert.equal(h.snapshot().value.rhythm,d.rhythm);assert.equal(encodePitchDocument(decodePitchDocument(wire(h))),wire(h));
 assert.equal(h.undo(),true);assert.equal(h.undo(),true);assert.equal(h.snapshot().value,d);
});
test('signed equal divisions of arbitrary exact periods, numeric translation and zero no-op',()=>{
 const h=make(),old=nativePair(h),d=h.snapshot().value;
 const step=exactDivisionShift('3/1','13','-7');
 assert.equal(m.intervalValueKey(step),'3:-7/13');near(m.evaluateIntervalValueCents(step),cents(3**(-7/13)));
 for(const args of [['1/1','13','1'],['1/2','13','1'],['2/1','0','1'],['2/1','22','1.5'],['2/1','22','1000001']])assert.throws(()=>exactDivisionShift(...args));
 assert.equal(h.commit(transform(h,{kind:'ed',period:'3/1',divisions:'13',steps:'0'}).p),false);
 const p=transform(h,{kind:'ed',period:'3/1',divisions:'13',steps:'-7',convert:true}).p;assert.equal(h.commit(p),true);
 checkNative(h.snapshot().value.project.events[0],old[0],ctx(h),cents(3**(-7/13)));
 assert.equal(h.undo(),true);assert.equal(h.snapshot().value,d);
 const shift=transform(h,{kind:'cents',cents:'-37.125'}).p;assert.equal(h.commit(shift),true);
 const event=h.snapshot().value.project.events[0];assert.equal(event.pitchAnchor,d.project.events[0].pitchAnchor);near(event.displacementCents,d.project.events[0].displacementCents-37.125);
 checkNative(event,old[0],ctx(h),-37.125);checkNative(h.snapshot().value.project.events[1],old[1],ctx(h),-37.125);
 for(const cents of ['NaN','Infinity','1e-400','0xFF','1e308'])assert.throws(()=>transform(h,{kind:'cents',cents}));
});
test('common-shift mixed-time quantization uses explicit native knot, not realized warp vertices or inferred identity',()=>{
 const h=make(),d=h.snapshot().value,old=nativePair(h);
 assert.throws(()=>transform(h,{kind:'quantize',eventId:'glide',knotIndex:'1'}),/tonal pitch snapping/);
 h.configure({snapSource:'tonal',pitchTargets:[{referenceId:'ji',memberId:'b'},{referenceId:'ji',memberId:'c'}],pitchVisible:'none'});
 const {p}=transform(h,{kind:'quantize',eventId:'glide',knotIndex:'1'}),delta=cents(300/275);
 near(p.details.deltaCents,delta);assert.equal(p.details.guide.members.length,2);
 for(let i=0;i<2;i++)checkNative(p.document.project.events[i],old[i],ctx(h),delta);
 assert.equal(p.document.project.events[0].pitchAnchor,d.project.events[0].pitchAnchor);
 assert.equal(h.commit(p),true);assert.equal(h.snapshot().value.project.events[0].knotIndex,1);
 assert.equal(h.commit(transform(h,{kind:'quantize',eventId:'glide',knotIndex:'1'}).p),false);
 h.configure({pitchTargets:'none'});assert.throws(()=>transform(h,{kind:'quantize',eventId:'glide',knotIndex:'1'}),/eligible/);
 assert.throws(()=>transform(h,{kind:'quantize',eventId:'glide',knotIndex:'99'}),/native knot/);
});
test('shape retune explicitly detaches, keeps native coordinates, and is atomically undoable',()=>{
 const h=make(),d=h.snapshot().value,old=nativePair(h);
 h.configure({snapSource:'tonal',pitchTargets:[{referenceId:'ji',memberId:'a'},{referenceId:'ji',memberId:'b'}]});
 assert.throws(()=>transform(h,{kind:'retune'}),/detach/);
 const {before,p}=transform(h,{kind:'retune',detach:true});
 assert.equal(h.snapshot().value,d);
 assert.ok(p.document.project.events.every(e=>!music.isPitchAnchoredContour(e)));
 const glide=p.document.project.events[0],note=p.document.project.events[1].event;
 assert.deepEqual(glide.pitchCurve.map(k=>k.offsetBeats),old[0].pitchCurve.map(k=>k.offsetBeats));
 glide.pitchCurve.forEach((k,i)=>near(k.pitch,cents([240,300,300][i])));
 note.pitchCurve.forEach(k=>near(k.pitch,cents(300)));
 const report=transformationReport(before,p,ids);assert.ok(report[0].maxShiftCents-report[0].minShiftCents>1);
 h.configure({pitchVisible:'none'});assert.throws(()=>h.commit(p),{code:'STALE'});
 assert.equal(h.snapshot().value,d);assert.equal(h.commit(transform(h,{kind:'retune',detach:true}).p),true);
 assert.equal(h.undo(),true);assert.equal(h.snapshot().value,d);
});
test('representative mixed transform capacity benchmark and numerical precision guard',()=>{
 const h=make(),d=h.snapshot().value;
 const durations=[];
 for(let i=0;i<45;i++){const start=performance.now(),{p}=transform(h,{kind:'ed',period:'3/1',divisions:'13',steps:'2',convert:true});h.cancel(p);if(i>=5)durations.push(performance.now()-start);}
 durations.sort((a,b)=>a-b);console.log('TRANSFORM_CAPACITY '+JSON.stringify({events:2,samples:40,p50Ms:durations[19],p95Ms:durations[37],node:process.version}));
 assert.equal(h.snapshot().value,d);assert.throws(()=>transform(h,{kind:'cents',cents:'1e-20'}),/precision/);
});

test('qualified negative period index and exact transposition preserve register and root',()=>{
 const h=createPitchWorkstationSession(fixture());bind(h,'glide',deg('c','ji','-1'),1,'preserve');
 const before=h.snapshot().value.project.events[0],old=nativePair(h)[0];
 const p=transform(h,{kind:'interval',interval:'3/2',convert:true},['glide']).p;
 const next=p.document.project.events[0];assert.equal(m.intervalValueKey(next.pitchAnchor.interval),'2:-4/1;3:1/1;5:1/1');
 assert.equal(next.displacementCents,before.displacementCents);checkNative(next,old,ctx(h),cents(1.5));
});
test('representative multi-event transform planning is bounded and preserves identity, time and history',()=>{
 const base=fixture(),events=[];
 for(let i=0;i<64;i++)events.push(music.createSecondsEvent({id:'voice-'+i,start:i/8,duration:.1,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:cents(220+i)},{offsetSeconds:.05,pitch:cents(245+i)}]}));
 const h=createPitchWorkstationSession(createPitchDocument({...base,project:music.createPitchContourProject({context:base.project.context,tempoMap:base.project.tempoMap,events})}));
 const ids=events.map(e=>e.event.id),before=h.snapshot(),samples=[];
 for(let i=0;i<25;i++){const start=performance.now(),{p}=transform(h,{kind:'ed',period:'2/1',divisions:'22',steps:'1'},ids);h.cancel(p);if(i>=5)samples.push(performance.now()-start);}
 samples.sort((a,b)=>a-b);console.log('TRANSFORM_CAPACITY '+JSON.stringify({events:64,knots:128,samples:20,p50Ms:samples[9],p95Ms:samples[18],node:process.version}));
 assert.equal(h.snapshot().value,before.value);assert.equal(h.snapshot().dirty,false);
});

test('explicit standalone conversion keeps exact resolved interval, displacement, sound, native knot and root',()=>{
 const h=createPitchWorkstationSession(fixture());bind(h,'glide',deg('c','ji','-1'),1,'preserve');
 const old=h.snapshot().value,original=nativePair(h);
 assert.throws(()=>transform(h,{kind:'convert'}),/explicit degree-to-interval/);
 const {p}=transform(h,{kind:'convert',convert:true});
 assert.equal(p.document.project.events[0].pitchAnchor.rootId,'R');assert.equal(m.intervalValueKey(p.document.project.events[0].pitchAnchor.interval),'2:-3/1;5:1/1');
 assert.equal(p.document.project.events[0].displacementCents,old.project.events[0].displacementCents);
 assert.deepEqual(p.document.project.events[0].offsets,old.project.events[0].offsets);assert.equal(p.document.project.events[0].knotIndex,1);
 checkNative(p.document.project.events[0],original[0],ctx(h));assert.equal(p.document.project.events[1],old.project.events[1]);
 assert.equal(h.commit(p),true);assert.equal(h.undo(),true);assert.equal(h.snapshot().value,old);
});
test('group quantize onto the bound anchor member realizes exactly when the residual displacement is below binary64 spacing',()=>{
 // Same reconstructed glide as the browser gate: degree c at 300 Hz, knot 1 at 275 Hz.
 const c=proposeTonalContext(null,{kind:'create',spec:{...spec('a 1/1\nb 5/4\nc 10/8'),newRoot:true,rootHz:240}}).context,base=fixture();
 const glide=music.reconstructPitchContour({anchor:'beats',id:'glide',startBeat:'1/3',durationBeats:'2/1',amplitude:.2,pitchAnchor:m.degreePitchIdentity({referenceId:'ji',memberId:'c',periodIndex:0n}),knotIndex:1,displacementCents:cents(275/300),offsets:[{offsetBeats:'0/1',cents:cents(220/275)},{offsetBeats:'2/3',cents:0},{offsetBeats:'3/2',cents:cents(330/275)}]},c);
 const h=createPitchWorkstationSession(createPitchDocument({...base,project:music.createPitchContourProject({context:c,tempoMap:base.project.tempoMap,events:[glide,base.project.events[1]]})}));
 const d=h.snapshot().value,old=nativePair(h);h.configure({snapSource:'tonal',pitchTargets:[{referenceId:'ji',memberId:'a'},{referenceId:'ji',memberId:'b'},{referenceId:'ji',memberId:'c'}]});
 const {p}=transform(h,{kind:'quantize',eventId:'glide',knotIndex:'1'}),delta=cents(300/275),next=p.document.project.events[0];
 near(p.details.deltaCents,delta);near(p.details.guide.pitch,cents(300));
 for(let i=0;i<2;i++)checkNative(p.document.project.events[i],old[i],ctx(h),delta);
 assert.equal(next.pitchAnchor,d.project.events[0].pitchAnchor);assert.equal(next.knotIndex,1);assert.equal(next.displacementCents,0);
 assert.equal(h.snapshot().value,d);assert.equal(h.commit(p),true);
 assert.deepEqual(decodePitchDocument(encodePitchDocument(h.snapshot().value)).project.events[0].displacementCents,0);
 assert.equal(h.undo(),true);assert.equal(h.snapshot().value,d);
});
