import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../../packages/xen-math/index.mjs';
import {createTempoMap,createReferenceGrid,createReferenceCollection} from '../../../packages/xen-rhythm/index.mjs';
import {createPitchContourProject,reconstructPitchContour,createSecondsEvent,createBeatEvent,isPitchAnchoredContour,realizeNativePitchContour,
 realizePitchContourProject,toPitchContourAudioEvents,createPitchDependencyHistory,transposePitchContourProjectExact,pitchAt} from '../../../packages/xen-music/index.mjs';
import {createPitchDocument,encodePitchDocument,decodePitchDocument,PROJECT_FILE_FORMAT} from '../pitch-document.mjs';
import {PitchPersistenceError} from '../../../packages/xen-music/strict-json.mjs';
const v=(n,d=1n)=>m.normalizeIntervalValue(m.makeRationalExpr(m.BigRational.from(n,d)));
const cents=hz=>1200*Math.log2(hz),near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' vs '+b);
const map=createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:2,bpm:120,interpolation:'step'}]});
const grid=createReferenceGrid({period:2,levels:[{id:'group',role:'group',steps:['3/2','1/2'],accents:['2/1','1/1']},{id:'pulse',role:'pulse',parentId:'group',steps:['1/2','1/2','1/2','1/2'],accents:null}]});
const rhythm=createReferenceCollection([{id:'main',grid},{id:'cross',grid:createReferenceGrid({period:3,origin:'1/3',levels:[]})}]);
function context(hz=240,a=v(4n,3n),b=v(4n,3n)){
 const t=m.createTuningReference({id:'t',rootHz:hz,period:v(2n),members:[{id:'a',interval:a},{id:'b',interval:b}]});
 return m.createPitchIdentityContext([{id:'root',hz},{id:'other',hz}],m.createPitchReferenceCollection([m.createTuningPitchReference('ref',t)]),[{referenceId:'ref',rootId:'root'}]);
}
const degree=(id,k=-1n)=>m.degreePitchIdentity({referenceId:'ref',memberId:id,periodIndex:k});
function fixture(){
 const c=context(),a=reconstructPitchContour({anchor:'beats',id:'glide',startBeat:'0/1',durationBeats:'2/1',amplitude:.2,pitchAnchor:degree('a'),
  knotIndex:1,displacementCents:12.5,offsets:[{offsetBeats:'0/1',cents:-600},{offsetBeats:'1/1',cents:0},{offsetBeats:'3/2',cents:300}]},c);
 const b=reconstructPitchContour({anchor:'seconds',id:'alias',start:1.55,duration:.3,amplitude:.15,pitchAnchor:degree('b'),knotIndex:1,displacementCents:-17.25,
  offsets:[{offsetSeconds:0,cents:50},{offsetSeconds:.125,cents:0}]},c);
 const i=reconstructPitchContour({anchor:'seconds',id:'interval',start:2,duration:.3,amplitude:.15,pitchAnchor:m.intervalPitchIdentity('other',v(3n,2n)),knotIndex:0,displacementCents:-.125,
  offsets:[{offsetSeconds:0,cents:0},{offsetSeconds:.25,cents:0}]},c);
 const free=createSecondsEvent({id:'free',start:2.5,duration:.5,amplitude:.15,pitchCurve:[{offsetSeconds:0,pitch:10000.123456789},{offsetSeconds:.25,pitch:9999.000000001}]});
 return createPitchDocument({project:createPitchContourProject({context:c,tempoMap:map,events:[a,b,i,free]}),rhythm});
}
test('native round trips preserve all binary64 offsets, exact times, independent roots and nominal aliases',()=>{
 const d=fixture(),s=encodePitchDocument(d),q=decodePitchDocument(s);
 assert.equal(encodePitchDocument(q),s);assert.deepEqual(q.project.events,d.project.events);assert.deepEqual(q.project.context,d.project.context);
 assert.deepEqual(q.rhythm,d.rhythm);
 assert.equal(q.project.events[0].pitchAnchor.position.periodIndex,-1n);assert.equal(q.project.events[0].knotIndex,1);
 assert.equal(q.project.events[1].displacementCents,-17.25);assert.ok(Object.isFrozen(q.project.events[0].offsets[0]));
 assert.equal(isPitchAnchoredContour(q.project.events[3]),false);
 assert.deepEqual(toPitchContourAudioEvents(q.project),toPitchContourAudioEvents(d.project));
 const realized=realizePitchContourProject(q.project,{maxErrorCents:.025}).events[0];
 for(let j=0;j<=2000;j++){const t=2*Math.log(2)*j/2000,b=2*Math.expm1(t/2);near(pitchAt(realized,Math.min(t,realized.duration)),cents(160)+12.5-600+600*Math.min(b,1.5),.025001);}
 const h=createPitchDependencyHistory(q.project),p=h.plan(context(240,v(5n,4n),v(3n,2n)),{retainReferenceIds:['ref']});
 assert.equal(h.commit(p),true);near(p.dependencies.events[0].anchorPitch,cents(150));near(p.dependencies.events[1].anchorPitch,cents(180));
 assert.deepEqual(p.project.events[0].offsets,q.project.events[0].offsets);
 assert.equal(h.undo(),true);assert.equal(h.snapshot().value,q.project);
 const trans=transposePitchContourProjectExact(q.project,['interval'],v(5n,4n));
 const back=transposePitchContourProjectExact(trans,['interval'],v(4n,5n));
 assert.deepEqual(back.events[2],q.project.events[2]);
});
test('complete decode rejects invalid geometry, unresolved identity, precision collapse, malformed rhythm and invalid audio',()=>{
 const d=fixture(),text=encodePitchDocument(d);
 for(const mutate of [
  x=>x.music.events[0].time.durationBeats='0/1',x=>x.music.events[0].pitch.knots[0].offsetBeats='1/2',
  x=>x.music.events[0].pitch.knots[2].offsetBeats='1/1',x=>x.music.events[1].time.duration=.01,
  x=>x.music.events[1].pitch.displacementCents=1e-20,x=>x.music.events[2].pitch.knots[1].cents=1e-20,
  x=>x.music.events[2].pitch.knots[1].cents=50000,x=>x.music.events[3].pitch.knots[0].pitch=0,
  x=>x.music.events[2].pitch.anchor.rootId='missing',x=>x.music.events[0].pitch.anchor.memberId='missing',
  x=>x.music.tempoMap.points[1].beat='0/1',x=>x.music.tempoMap.points[1].bpm='1/10000',
  x=>x.rhythm.grids[0].grid.levels[1].steps[0]='3/4',x=>x.rhythm.grids[0].grid.levels[1].parentId='missing',
  x=>x.music.events[2].pitch.anchor.interval='2:1/100000000000000000000',
  x=>{x.music.events[2].time.start=1e20;x.music.events[2].time.duration=1;},
  x=>{x.music.events[2].pitch.anchor.rootId='root';x.music.events[2].pitch.anchor.interval='2:1/100000000000000000000';}
 ]){const w=JSON.parse(text);mutate(w);assert.throws(()=>decodePitchDocument(JSON.stringify(w)),PitchPersistenceError);}
 assert.equal(encodePitchDocument(d),text);
 const w=JSON.parse(text);w.music.events[2].pitch.anchor={kind:'interval',rootId:'root',interval:'2:-1/1;3:1/1'};
 const e=JSON.parse(JSON.stringify(w.music.events[2]));e.id='collision';e.pitch.anchor.interval='2:-99999999999999999999/100000000000000000000;3:1/1';w.music.events.push(e);
 assert.throws(()=>decodePitchDocument(JSON.stringify(w)),/collapse numerically/);
});
test('bounded temporal rational intermediate growth rejects hostile tempo; scope restored',()=>{
 const d=fixture(),w=JSON.parse(encodePitchDocument(d)),den=1n<<1024n;
 w.music.tempoMap.points=Array.from({length:30},(_,i)=>({beat:i+'/1',bpm:(60n*den+BigInt(2*i+1))+'/'+den,interpolation:'step'}));
 assert.throws(()=>decodePitchDocument(JSON.stringify(w)),/Rational document (intermediate size|arithmetic work) limit/);
 const huge=JSON.parse(encodePitchDocument(d));huge.music.events[0].time.startBeat='1/'+ '9'.repeat(2000);
 assert.throws(()=>decodePitchDocument(JSON.stringify(huge)),PitchPersistenceError);
 assert.equal(encodePitchDocument(decodePitchDocument(encodePitchDocument(d))),encodePitchDocument(d));
});
test('representative 10k events / 100k native knots benchmark',t=>{
 const events=Array.from({length:10000},(_,i)=>({id:'event-'+i,time:{kind:'seconds',start:i*.02,duration:.1},amplitude:.1,
  pitch:{kind:'absolute',knots:Array.from({length:10},(_,j)=>({offsetSeconds:j*.01,pitch:10000+j}))}}));
 const wire={format:PROJECT_FILE_FORMAT,pitchContext:null,music:{format:'xen-music-contour-v1',tempoMap:null,events},rhythm:null};
 const text=JSON.stringify(wire),before=process.memoryUsage().heapUsed,start=performance.now(),d=decodePitchDocument(text),elapsed=performance.now()-start,after=process.memoryUsage().heapUsed;
 assert.equal(d.project.events.length,10000);assert.equal(d.project.events.reduce((n,e)=>n+e.event.pitchCurve.length,0),100000);
 t.diagnostic('PERSISTENCE_BENCHMARK '+JSON.stringify({events:10000,knots:100000,bytes:Buffer.byteLength(text),decodeMs:Math.round(elapsed),heapDeltaMiB:Math.round((after-before)/1048576*10)/10,processMaxRSSKiB:process.resourceUsage().maxRSS,node:process.version,platform:process.platform,arch:process.arch}));
});

test('aggregate native point limit is rejected before reconstruction',()=>{
 const knots=Array.from({length:15626},(_,i)=>({offsetSeconds:i,pitch:10000}));
 const events=Array.from({length:16},(_,i)=>({id:'a'+i,time:{kind:'seconds',start:0,duration:15626},amplitude:.1,pitch:{kind:'absolute',knots}}));
 assert.throws(()=>decodePitchDocument(JSON.stringify({format:PROJECT_FILE_FORMAT,pitchContext:null,music:{format:'xen-music-contour-v1',tempoMap:null,events},rhythm:null})),/aggregate native point limit exceeded/);
});

test('seeded native round trips and independent trajectory oracles across JI, ED, finite and non-octave references',()=>{
 let seed=0x5d4;const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed>>>8)%n;};
 const centsOf=hz=>1200*Math.log2(hz);
 for(let run=0;run<80;run++){
  const hz=180+random(240),divisions=7+random(24),steps=random(divisions),period=run%3===0?3:2,finite=run%5===0;
  const exact=run%2===0?m.powerIntervalValue(v(BigInt(period)),m.BigRational.from(BigInt(steps),BigInt(divisions))):v(5n,4n);
  const numerical=run%2===0?period**(steps/divisions):1.25;
  const tuning=m.createTuningReference({id:'t',rootHz:hz,period:finite?null:v(BigInt(period)),members:[{id:'a',interval:exact},{id:'alias',interval:exact}]});
  const c=m.createPitchIdentityContext([{id:'r',hz},{id:'other',hz}],m.createPitchReferenceCollection([m.createTuningPitchReference('ref',tuning)]),[{referenceId:'ref',rootId:'r'}]);
  const index=finite?0:random(3)-1,displacement=(random(81)-40)/8,delta=25+random(700),beat=run%2===0;
  const anchor=run%4===0?m.intervalPitchIdentity('other',exact):m.degreePitchIdentity({referenceId:'ref',memberId:run%2===0?'a':'alias',periodIndex:BigInt(index)});
  const expectedRoot=centsOf(hz*numerical*(anchor.kind==='degree'?period**index:1));
  const e=reconstructPitchContour({anchor:beat?'beats':'seconds',id:'e',...(beat?{startBeat:'0/1',durationBeats:'2/1'}:{start:0,duration:2}),amplitude:.2,pitchAnchor:anchor,knotIndex:1,displacementCents:displacement,
   offsets:beat?[{offsetBeats:'0/1',cents:-delta},{offsetBeats:'1/1',cents:0},{offsetBeats:'3/2',cents:delta/2}]:[{offsetSeconds:0,cents:-delta},{offsetSeconds:1,cents:0},{offsetSeconds:1.5,cents:delta/2}]},c);
  const free=createSecondsEvent({id:'free',start:3,duration:1,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:10000.123456789}]});
  const d=createPitchDocument({project:createPitchContourProject({context:c,tempoMap:map,events:[e,free]})});
  const encoded=encodePitchDocument(d),reopened=decodePitchDocument(encoded);
  assert.equal(encodePitchDocument(reopened),encoded);
  assert.deepEqual(reopened.project.events,d.project.events);
  const realized=realizePitchContourProject(reopened.project,{maxErrorCents:.025}).events[0];
  for(let j=0;j<=100;j++){const t=(beat?2*Math.log(2):2)*j/100,b=beat?2*Math.expm1(t/2):t;
   near(pitchAt(realized,Math.min(t,realized.duration)),expectedRoot+displacement-delta+delta*Math.min(b,1.5),.025001);}
 }
});

test('integrated exact identity, retuning, freeform translation, tempo replacement, persistence and detaching',async()=>{
 const {translatePitchContourProject,withPitchContourTempo,pitchDependencyIndex}=await import('../../../packages/xen-music/index.mjs');
 const {createPitchDocumentSession}=await import('../pitch-document-session.mjs');
 const original=fixture(),bytes=encodePitchDocument(original),session=createPitchDocumentSession(decodePitchDocument(bytes));
 const p=session.snapshot().value.project,h=createPitchDependencyHistory(p),a=p.events[0].pitchAnchor,b=p.events[1].pitchAnchor;
 assert.equal(m.compareMusicalPitchExact(p.context,a,b),true);
 assert.notEqual(a.position.memberId,b.position.memberId);
 assert.equal(m.compareMusicalPitchExact(p.context,m.intervalPitchIdentity('other',v(2n,3n)),a),null);
 const next=context(240,v(5n,4n),v(3n,2n));
 const first=h.plan(next,{retainReferenceIds:['ref']});
 assert.throws(()=>h.plan(next),/continuity/);assert.equal(h.snapshot().value,p);
 assert.equal(h.commit(first),true);
 const moved=translatePitchContourProject(h.snapshot().value,['glide','free'],17.25);
 const shifted=transposePitchContourProjectExact(moved,['interval'],v(7n,5n));
 assert.equal(m.intervalValueKey(shifted.events[2].pitchAnchor.interval),m.intervalValueKey(v(21n,10n)));
 assert.equal(shifted.events[0].displacementCents,29.75);
 assert.deepEqual(shifted.events[0].offsets,p.events[0].offsets);
 assert.equal(isPitchAnchoredContour(shifted.events[3]),false);
 const periodMap=createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-period'},{beat:2,bpm:120,interpolation:'step'}]});
 const warped=withPitchContourTempo(shifted,periodMap);
 assert.deepEqual(warped.events,shifted.events);
 const newDoc=createPitchDocument({...session.snapshot().value,project:warped});
 assert.equal(session.edit(()=>newDoc,'Integrated musical edit'),true);
 const staleSave=session.beginSave();assert.equal(session.undo(),true);
 assert.equal(session.completeSave(staleSave,{success:true}),false);
 assert.equal(encodePitchDocument(session.snapshot().value),bytes);assert.equal(session.redo(),true);
 const save=session.beginSave();assert.equal(session.completeSave(save,{success:true}),true);
 const saved=decodePitchDocument(save.text);assert.equal(encodePitchDocument(saved),save.text);
 const reopenedHistory=createPitchDependencyHistory(saved.project);
 assert.throws(()=>reopenedHistory.commit(first),/stale/);
 assert.deepEqual(saved.rhythm,original.rhythm);
 const realized=realizePitchContourProject(saved.project,{maxErrorCents:.025}).events[0];
 near(realized.duration,1.5,1e-12);
 for(let j=0;j<=2000;j++){
  const t=1.5*j/2000,beat=4*(1-Math.sqrt(1-t/2));
  near(pitchAt(realized,Math.min(t,realized.duration)),cents(150)+29.75-600+600*Math.min(beat,1.5),.025001);
 }
 const dep=pitchDependencyIndex(saved.project);assert.deepEqual(dep.positions.map(x=>x.key),['ref:a:-1','ref:b:-1']);
 assert.equal(m.compareMusicalPitchExact(saved.project.context,saved.project.events[0].pitchAnchor,saved.project.events[1].pitchAnchor),false);
 const detached=reopenedHistory.plan(null,{actions:saved.project.events.filter(isPitchAnchoredContour).map(e=>({eventId:e.id,kind:'detach'}))});
 assert.deepEqual(toPitchContourAudioEvents(detached.project),toPitchContourAudioEvents(saved.project));
 assert.equal(reopenedHistory.commit(detached),true);
 assert.deepEqual(detached.project.events,saved.project.events.map(e=>realizeNativePitchContour(e,saved.project.context)));
 assert.equal(reopenedHistory.undo(),true);assert.equal(reopenedHistory.snapshot().value,saved.project);
 const bad=session.beginLoad();const corrupted=JSON.parse(save.text);corrupted.pitchContext.roots=[];
 assert.throws(()=>session.prepareLoad(bad,JSON.stringify(corrupted)));
 assert.equal(session.snapshot().value,newDoc);assert.equal(session.snapshot().dirty,false);
 const token=session.beginLoad(),candidate=session.prepareLoad(token,bytes);
 assert.equal(session.commitLoad(candidate).canUndo,false);assert.equal(encodePitchDocument(session.snapshot().value),bytes);
});
test('nonadjacent distinct contour offsets cannot silently collapse in a persisted event',()=>{
 const original=fixture(),w=JSON.parse(encodePitchDocument(original));
 const event=w.music.events[2];
 event.pitch.knots=[{offsetSeconds:0,cents:0},{offsetSeconds:.05,cents:100},{offsetSeconds:.1,cents:200},{offsetSeconds:.15,cents:100+2**-46}];
 assert.notEqual(event.pitch.knots[1].cents,event.pitch.knots[3].cents);
 assert.throws(()=>decodePitchDocument(JSON.stringify(w)),/contour collapses/);
 // Truly repeated offsets remain valid, including nonadjacent repetition.
 event.pitch.knots[3].cents=100;
 const valid=decodePitchDocument(JSON.stringify(w));
 assert.equal(valid.project.events[2].offsets[1].cents,valid.project.events[2].offsets[3].cents);
});
test('distinct exact anchors with different cents but identical binary64 frequency cannot coexist under one root',()=>{
 const c=m.createPitchIdentityContext([{id:'r',hz:220},{id:'other',hz:220}],m.createPitchReferenceCollection(),[]);
 let previous,pair;
 for(let j=0;j<300;j++){
  const a=m.intervalPitchIdentity('r',m.powerIntervalValue(v(2n),m.BigRational.from(500000000000000n+BigInt(j),1000000000000000n)));
  const r=m.resolveMusicalPitch(c,a);
  if(previous&&previous.pitch!==r.pitch&&previous.hz===r.hz){pair=[previous.identity,a];break;}
  previous=r;
 }
 assert.ok(pair,'fixture must exhibit cents-to-Hz collapse');
 const event=(id,pitchAnchor)=>reconstructPitchContour({anchor:'seconds',id,start:0,duration:1,amplitude:.1,pitchAnchor,knotIndex:0,displacementCents:0,offsets:[{offsetSeconds:0,cents:0}]},c);
 const a=event('a',pair[0]),b=event('b',pair[1]);
 const invalid=createPitchContourProject({context:c,events:[a,b]});
 assert.throws(()=>createPitchDocument({project:invalid}),/collapse numerically in frequency/);
 const valid=createPitchContourProject({context:c,events:[a,event('b',m.intervalPitchIdentity('other',pair[1].interval))]});
 const saved=decodePitchDocument(encodePitchDocument(createPitchDocument({project:valid})));
 assert.equal(saved.project.events[1].pitchAnchor.rootId,'other');
 assert.equal(m.compareMusicalPitchExact(saved.project.context,saved.project.events[0].pitchAnchor,saved.project.events[1].pitchAnchor),null);
});
