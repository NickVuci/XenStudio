// The tempo graph. Oracles are literal or closed-form values, never the function under test.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createConstantTempoMap} from 'xencore/rhythm';
import {parseTempoEditor} from 'xencore/project';
import {bpmToY,laneRange,laneTicks,sampleLane,yToBpm} from '../src/tempo-lane.mjs';

test('B07-D06 lane sampling from the authoritative mapping',()=>{
 const flat=sampleLane(createConstantTempoMap(120),0,8,400);
 assert.deepEqual(flat.path,[{t:0,bpm:120},{t:8,bpm:120}]);assert.deepEqual(flat.knots.map(k=>k.index),[0]);
 // Step jump: a vertical segment at the boundary (two samples at one time).
 const step=sampleLane(parseTempoEditor('0','0 60 step\n2 120 step'),0,4,400);
 assert.deepEqual(step.path,[{t:0,bpm:60},{t:2,bpm:60},{t:2,bpm:120},{t:4,bpm:120}]);
 // Linear period 60→120 over 4 beats: analytic tempo 60/√(1 − t/4) for 0 ≤ t ≤ 3 s.
 const ramp=sampleLane(parseTempoEditor('0','0 60 linear-period\n4 120 step'),0,6,300);
 const inside=ramp.path.filter(q=>q.t>0&&q.t<3);
 assert.ok(inside.length>100&&ramp.path.length<=2*300+4,'≤ 2 samples per pixel');
 for(const q of inside)assert.ok(Math.abs(q.bpm-60/Math.sqrt(1-q.t/4))<1e-6,'t='+q.t);
 assert.deepEqual(ramp.knots.map(k=>[k.index,k.t]),[[0,0],[1,3]]);
 assert.deepEqual(laneRange(ramp),{min:60/1.1,max:120*1.1});
 // Bounded by width, not map length: a 4096-point map in a short view.
 const rows=Array.from({length:4096},(_,i)=>i+' '+(60+i%7)+' '+(i===4095?'step':'linear-bpm')).join('\n');
 const big=sampleLane(parseTempoEditor('0',rows),100,2,50);
 assert.ok(big.path.length<=2*50+2*4+8,'samples '+big.path.length);
});

test('PR #23 review: a step exactly at the right edge enters the axis range and path',()=>{
 const s=sampleLane(parseTempoEditor('0','0 60 step\n2 120 step'),0,2,200);
 assert.deepEqual(s.path,[{t:0,bpm:60},{t:2,bpm:60},{t:2,bpm:120}]);assert.equal(s.max,120);assert.deepEqual(s.knots.map(k=>k.index),[0,1]);
});

test('log axis round trip, and ticks inside the range',()=>{
 const range={min:50,max:200};
 for(const bpm of [50,80,123.4,200])assert.ok(Math.abs(yToBpm(bpmToY(bpm,range,4,80),range,4,80)-bpm)<1e-9);
 assert.equal(bpmToY(200,range,4,80),4);assert.equal(bpmToY(50,range,4,80),84);
 assert.deepEqual(laneTicks(range),[50,100,150,200]);
});
