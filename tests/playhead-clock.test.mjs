import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlayheadClock} from '../src/playhead-clock.mjs';

function reader(start=0,loop=false,advance=0){
  const clock=createPlayheadClock();clock.reset(start);
  return (position,now)=>clock.read({position,duration:10},now,loop,advance);
}
test('holds during preroll and resets on seek',()=>{
  const read=reader(4,false,100);
  assert.equal(read(4,0),4);assert.equal(read(4,150),4);
  assert.ok(Math.abs(read(4.1,250)-4.2)<1e-9);
  const clock=createPlayheadClock();clock.reset(0);clock.read({position:5,duration:10},5000);
  clock.reset(2);assert.equal(clock.read({position:2,duration:10},5016),2);
});
test('quantized clock has smoother steps without accumulating drift',()=>{
  const read=reader();let previous=0,rawPrevious=0,rawError=0,error=0;
  for(let n=0;n<590;n++){
    const t=n/60,raw=Math.floor(t*30)/30,shown=read(raw,t*1000);
    assert.ok(shown>=previous && Math.abs(shown-raw)<=.020001);
    rawError+=Math.abs(raw-rawPrevious-1/60);
    error+=Math.abs(shown-previous-1/60);
    previous=shown;rawPrevious=raw;
  }
  assert.ok(error<rawError/2);
});
test('stalls are bounded and dropped frames re-anchor immediately',()=>{
  const read=reader();read(1,0);read(1,16);read(1,32);
  assert.ok(read(1,1000)<=1.02);assert.equal(read(2,2000),2);
});
test('advance wraps once, then follows the new cycle',()=>{
  const read=reader(9,true,100);
  assert.ok(Math.abs(read(9.95,950)-.05)<1e-9);
  assert.ok(Math.abs(read(.01,1010)-.11)<1e-9);
  assert.equal(reader(9,false,100)(9.95,950),10);
});
test('no premature wrap when the last sample repeats',()=>{
  const read=reader(9,true);read(9.99,0);assert.equal(read(9.99,16),9.99);
  assert.equal(read(.01,32),.01);
});
