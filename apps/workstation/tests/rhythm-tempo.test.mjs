// B.07.4 Tempo model: point table, playhead read-out, timing consequences,
// graph lane sampling and gesture rationalisation. Oracles are literal exact
// strings or closed-form analytic values, never the function under test.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as music from '../../../packages/xen-music/index.mjs';
import * as r from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument} from '../pitch-document.mjs';
import {createPitchWorkstationSession} from '../pitch-workstation-session.mjs';
import {parseTempoEditor} from '../tempo-editor.mjs';
import * as T from '../rhythm-tempo-model.mjs';

const seconds=music.createSecondsEvent({id:'s',start:.5,duration:1,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:6000}]});
const beats=music.createBeatEvent({anchor:'beats',id:'b',startBeat:'1',durationBeats:'2',amplitude:.1,pitchCurve:[{offsetBeats:'0',pitch:6000},{offsetBeats:'1',pitch:6100},{offsetBeats:'2',pitch:6200}]});
const doc=(map=r.createConstantTempoMap(60))=>createPitchDocument({project:music.createPitchContourProject({tempoMap:map,events:[seconds,beats]})});
const rows=(...list)=>list.map(([beat,bpm,interpolation])=>({beat,bpm,interpolation}));

test('R-025 table rows and exact text commit identical canonical maps',()=>{
 const table=T.mapFromRows('-0.25',rows(['-0.5','60','linear-period'],['1.5','120','linear-bpm'],['7/2','60','step']));
 const text=parseTempoEditor('-1/4','-1/2 60 linear-period\n3/2 120 linear-bpm\n7/2 60 step');
 assert.equal(r.serializeTempoMap(table),r.serializeTempoMap(text));
 assert.equal(table.startSeconds,'-1/4');assert.deepEqual(table.points.map(p=>p.beat),['-1/2','3/2','7/2']);
 // Display rows are compact and parse back to the same map.
 assert.deepEqual(T.rowsFromMap(table),rows(['-0.5','60','linear-period'],['1.5','120','linear-bpm'],['3.5','60','step']));
 assert.equal(T.startText(table),'-0.25');
 assert.equal(r.serializeTempoMap(T.mapFromRows(T.startText(table),T.rowsFromMap(table))),r.serializeTempoMap(table));
 assert.equal(T.mapFromRows('0',rows(['0','120.5','step'])).points[0].bpm,'241/2');
 assert.equal(T.mapFromRows('0',rows(['1/3','100','step'])).points[0].beat,'1/3','non-terminating fractions stay exact');
});

test('the point table rejects what the text editor rejects, naming the row',()=>{
 const bad=[
  [rows(['0','120','linear-bpm']),/last row.*step/],[rows(['0','0','step']),/Row 1 ♩ must be greater than zero/],
  [rows(['0','120','step'],['0','90','step']),/Row 2 beat must be later than row 1/],[rows(['1','120','step'],['0','90','step']),/Row 2 beat/],
  [rows(['0','120','unknown']),/curve must be/],[rows(['0','1000001','step']),/numerical evaluation envelope/],[rows(['x','120','step']),/Row 1 beat/],
  [rows(['0','-5','step']),/Row 1 ♩/],[[],/1–4096/]
 ];
 for(const [list,error] of bad)assert.throws(()=>T.mapFromRows('0',list),error);
 assert.throws(()=>T.mapFromRows('soon',rows(['0','120','step'])),/Start seconds/);
});

test('point operations keep untouched points byte-identical',()=>{
 const base=parseTempoEditor('0','0 60 linear-period\n4 120 linear-bpm\n8 60 step');
 const moved=T.movePoint(base,1,{bpm:'90'});
 assert.deepEqual(moved.points[0],base.points[0]);assert.deepEqual(moved.points[2],base.points[2]);assert.equal(moved.points[1].bpm,'90/1');assert.equal(moved.points[1].beat,'4/1');
 // Inserted inside a linear-period ramp: continues the ramp, tempo there to 0.01.
 // Oracle: linear period 1 s → 0.5 s over 4 beats, at beat 2 the period is 0.75 s → 80 BPM.
 const added=T.insertPoint(base,'2');
 assert.deepEqual(added.points[1],{beat:'2/1',bpm:'80/1',interpolation:'linear-period'});
 for(const i of [0,2,3])assert.deepEqual(added.points[i],base.points[i===0?0:i-1]);
 const after=T.insertPoint(base,'10',{bpm:'100'});assert.deepEqual(after.points.at(-1),{beat:'10/1',bpm:'100/1',interpolation:'step'});assert.equal(after.points[2].interpolation,'step');
 assert.throws(()=>T.insertPoint(base,'4'),/already a tempo point at beat 4/);
 const dropped=T.removePoint(base,2);assert.deepEqual(dropped.points.map(p=>p.interpolation),['linear-period','step'],'the new last point holds');
 assert.deepEqual(T.removePoint(base,1).points,[base.points[0],base.points[2]]);
 assert.throws(()=>T.removePoint(base,0),/first tempo point/);
 assert.throws(()=>T.movePoint(base,1,{beat:'8'}),/between its neighbours/);
 assert.equal(T.movePoint(base,0,{beat:'3',bpm:'61'}).points[0].beat,'0/1','the first point keeps its beat');
});

test('B07-D07 gesture rationalisation and neighbour clamp',()=>{
 assert.equal(T.rationaliseBeat(1.01),'1/1');assert.equal(T.rationaliseBeat(1.02),'49/48');assert.equal(T.rationaliseBeat(-0.26),'-1/4');
 assert.equal(T.rationaliseBpm(120.004),'120/1');assert.equal(T.rationaliseBpm(96.427),'9643/100');assert.equal(T.rationaliseBpm(96.45),'1929/20');assert.equal(T.rationaliseBpm(-3),'1/100');
 const map=parseTempoEditor('0','0 60 step\n2 90 step\n4 120 step');
 assert.equal(T.dragBeat(map,1,2.52),'121/48');
 assert.equal(T.dragBeat(map,1,9),'191/48','clamped strictly before the next point');
 assert.equal(T.dragBeat(map,1,-3),'1/48','clamped strictly after the previous point');
 assert.equal(T.dragBeat(map,1,2.52,'3'),'3/1','an admissible snap target wins');
 assert.equal(T.dragBeat(map,1,2.52,'4'),'121/48','an inadmissible snap target is ignored');
 assert.equal(T.dragBeat(map,2,100),'100/1','the last point is free to move later');
 assert.equal(T.dragBeat(map,0,3),'0/1','the first point keeps its beat');
 const tight=parseTempoEditor('0','0 60 step\n1/96 60 step\n1/48 60 step');assert.equal(T.dragBeat(tight,1,0),null,'no 1/48 position fits');
});

test('R-026 playhead tempo read-out',()=>{
 assert.equal(T.playheadTempo(r.createConstantTempoMap(120),3).text,'♩ = 120');
 assert.equal(T.playheadTempo(r.createConstantTempoMap('241/2'),3).text,'♩ = 120.5');
 const ramp=parseTempoEditor('0','0 60 linear-bpm\n4 120 step');
 // Oracle: linear BPM 60→120 over 4 beats; t = 2 ln 2 s is where BPM = 60·√2.
 assert.equal(T.playheadTempo(ramp,2*Math.log(2)).text,'♩ ≈ 84.85');assert.equal(T.playheadTempo(ramp,2*Math.log(2)).exact,false);
 assert.equal(T.playheadTempo(ramp,100).text,'♩ = 120','after the last point the tempo is held');
 assert.equal(T.playheadTempo(parseTempoEditor('0','0 60 step\n1 90 step'),1).text,'♩ = 90','right-continuous at a step boundary');
 assert.equal(T.playheadTempo(parseTempoEditor('1','0 60 step'),0).text,'♩ = 60','before the anchor the first tempo extends back');
 assert.equal(T.playheadTempo(null,1),null);
});

test('timing consequences: beat notes move, seconds notes stay',()=>{
 const p=doc().project;
 assert.deepEqual(T.affectedCounts(p,p.tempoMap,p.tempoMap),{beats:1,moved:0,seconds:1,unknown:0});
 assert.deepEqual(T.affectedCounts(p,p.tempoMap,r.createConstantTempoMap(120)),{beats:1,moved:1,seconds:1,unknown:0});
 // A change after the note's end (beat 3) moves nothing.
 assert.equal(T.affectedCounts(p,p.tempoMap,parseTempoEditor('0','0 60 step\n5 90 step')).moved,0);
 // A change at beat 2 keeps the start (beat 1) and the middle knot (beat 2) but moves the end.
 assert.equal(T.affectedCounts(p,p.tempoMap,parseTempoEditor('0','0 60 step\n2 90 step')).moved,1);
 assert.equal(T.affectedText({beats:1,moved:1,seconds:1,unknown:0}),'1 beat-anchored note will move; 1 seconds note stays in place.');
 assert.equal(T.affectedText({beats:2,moved:0,seconds:5,unknown:0}),'Beat-anchored notes keep their timing; 5 seconds notes stay in place.');
 assert.equal(T.affectedText({beats:0,moved:0,seconds:0,unknown:0}),'No notes yet; nothing moves.');
});

test('one undoable tempo edit; identical maps are a no-op',()=>{
 const host=createPitchWorkstationSession(doc());
 assert.equal(T.planMap(host.snapshot().value,r.createConstantTempoMap(60)),null);
 const next=T.insertPoint(host.snapshot().value.project.tempoMap,'2',{bpm:'120'}),plan=T.planMap(host.snapshot().value,next,'Add tempo point');
 assert.equal(plan.command.kind,'tempo');
 const before=host.snapshot();assert.ok(host.commit(host.prepare(plan.command),plan.label));
 const after=host.snapshot();assert.equal(after.undoLabel,'Add tempo point');assert.notEqual(after.revision,before.revision);
 const ev=id=>after.realized.events.find(e=>e.id===id);
 assert.equal(ev('s').start,.5,'seconds note fixed');
 // Oracle: beat 1 at 60 BPM = 1 s; beat 1→2 = 1 s, beat 2→3 at 120 BPM = 0.5 s.
 assert.equal(ev('b').start,1);assert.equal(ev('b').duration,1.5);
 host.undo();assert.equal(host.snapshot().value.project.tempoMap.points.length,1);
});

test('B07-D06 lane sampling from the authoritative mapping',()=>{
 const flat=T.sampleLane(r.createConstantTempoMap(120),0,8,400);
 assert.deepEqual(flat.path,[{t:0,bpm:120},{t:8,bpm:120}]);assert.deepEqual(flat.knots.map(k=>k.index),[0]);
 // Step jump: a vertical segment at the boundary (two samples at one time).
 const step=T.sampleLane(parseTempoEditor('0','0 60 step\n2 120 step'),0,4,400);
 assert.deepEqual(step.path,[{t:0,bpm:60},{t:2,bpm:60},{t:2,bpm:120},{t:4,bpm:120}]);
 const boundary=T.sampleLane(parseTempoEditor('0','0 60 step\n2 120 step'),0,2,200);
 assert.deepEqual(boundary.path,[{t:0,bpm:60},{t:2,bpm:60},{t:2,bpm:120}],'include the right-continuous value at the final boundary');
 // Linear period 60→120 over 4 beats: analytic tempo 60/√(1 − t/4) for 0 ≤ t ≤ 3 s.
 const ramp=T.sampleLane(parseTempoEditor('0','0 60 linear-period\n4 120 step'),0,6,300);
 const inside=ramp.path.filter(q=>q.t>0&&q.t<3);
 assert.ok(inside.length>100&&ramp.path.length<=2*300+4,'≤ 2 samples per pixel');
 for(const q of inside)assert.ok(Math.abs(q.bpm-60/Math.sqrt(1-q.t/4))<1e-6,'t='+q.t);
 assert.deepEqual(ramp.knots.map(k=>[k.index,k.t]),[[0,0],[1,3]]);
 assert.deepEqual(T.laneRange(ramp),{min:60/1.1,max:120*1.1});
 // Bounded by width, not map length: a 4096-point map in a short view.
 const rowsText=Array.from({length:4096},(_,i)=>i+' '+(60+i%7)+' '+(i===4095?'step':'linear-bpm')).join('\n');
 const big=T.sampleLane(parseTempoEditor('0',rowsText),100,2,50);
 assert.ok(big.path.length<=2*50+2*4+8,'samples '+big.path.length);
 // Log axis round trip and ticks inside the range.
 const range={min:50,max:200};
 for(const bpm of [50,80,123.4,200])assert.ok(Math.abs(T.yToBpm(T.bpmToY(bpm,range,4,80),range,4,80)-bpm)<1e-9);
 assert.equal(T.bpmToY(200,range,4,80),4);assert.equal(T.bpmToY(50,range,4,80),84);
 assert.deepEqual(T.laneTicks(range),[50,100,150,200]);
});

test('mode text distinguishes constant, variable and free',()=>{
 assert.match(T.modeText(null),/free time/);
 assert.equal(T.modeText(r.createConstantTempoMap('241/2')),'Constant tempo · ♩ = 120.5 from beat 0 at 0 s.');
 assert.equal(T.modeText(parseTempoEditor('0','0 60 linear-period\n4 120 linear-bpm\n8 60 step')),'Variable tempo · 3 points (linear period, linear bpm) · ♩ 60 → 60.');
});

test('PR #23 review: a step exactly at the right edge enters the axis range and path',()=>{
 const s=T.sampleLane(parseTempoEditor('0','0 60 step\n2 120 step'),0,2,200);
 assert.deepEqual(s.path.at(-1),{t:2,bpm:120});assert.equal(s.max,120);assert.deepEqual(s.knots.map(k=>k.index),[0,1]);
});
