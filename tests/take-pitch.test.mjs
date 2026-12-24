import test from 'node:test';
import assert from 'node:assert/strict';
import {analyse, corrections, retune,pitchFollower,refineTrace,stableTarget} from '../src/take-pitch.mjs';
import {monoWav,takeEnd,playTakes} from '../src/take-audio.mjs';

const tone=(rate,hz)=>Float32Array.from({length:rate},(_,i)=>.5*Math.sin(i*hz*2*Math.PI/rate));
function median(samples,rate) {
  const pitches=analyse(samples,rate).map(p=>p.hz).filter(Boolean).sort((x,y)=>x-y);
  assert.ok(pitches.length>50);
  return pitches[Math.floor(pitches.length/2)];
}

test('monophonic detector reads arbitrary Hz and leaves silence unvoiced',()=>{
  for (const rate of [44100,48000]) for (const hz of [60,146.8,317.25,445,997,1370])
    assert.ok(Math.abs(median(tone(rate,hz),rate)-hz)<.15);
  assert.ok(analyse(new Float32Array(44100),44100).every(p=>p.hz===null));
});

test('retuning modifies actual PCM in either direction without changing source or length',()=>{
  for (const rate of [44100,48000]) {
    const samples=tone(rate,445), original=samples.slice(), points=analyse(samples,rate);
    for (const target of [440,440*2**(1/22),440*16/15]) {
      const tuned=corrections(points,()=>target,1);
      const output=retune(samples,rate,points,tuned);
      assert.equal(output.length,original.length);
      assert.deepEqual(samples,original);
      assert.ok(Math.abs(median(output,rate)-target)<.3);
    }
  }
});

test('strength interpolates in cents and does not turn breaths into notes',()=>{
  const p=[{hz:440,time:0},{hz:null,time:.1},{hz:880,time:.2}];
  const tuned=corrections(p,()=>880,.5);
  assert.equal(tuned[0].hz,440*Math.SQRT2);
  assert.equal(tuned[1].hz,null);
  assert.deepEqual(corrections(p,()=>880,0),p);
  const raw=tone(44100,440);
  raw.fill(0,12000,32000);
  const pts=analyse(raw,44100);
  const wet=retune(raw,44100,pts,corrections(pts,()=>462,1));
  assert.ok(wet.subarray(13000,31000).every(v=>v===0));
});

test('WAV encodes original rate and PCM, take playback seeks and cancels',()=>{
  const samples=tone(44100,445), wav=new DataView(monoWav(samples,44100).buffer);
  assert.equal(wav.getUint32(24,true),44100);
  assert.equal(wav.getUint32(40,true),samples.length*2);
  assert.equal(wav.getInt16(46,true),Math.round(samples[1]*32767));
  const starts=[],stops=[];
  const context={createBuffer:()=>({copyToChannel(){}}),createBufferSource:()=>({
    start:(...args)=>starts.push(args),connect(){},stop:()=>stops.push(true),disconnect(){}
  })};
  const takes=[0,1,3].map(start=>({start,rate:44100,samples}));
  assert.equal(takeEnd(takes),4);
  const stop=playTakes({context},takes,7,1.5);
  assert.deepEqual(starts,[[7,.5],[8.5,0]]);
  stop();assert.equal(stops.length,2);
});

test('live marker rejects isolated octaves, holds brief gaps and follows a real leap',()=>{
  const read=pitchFollower();
  const series=[440,440,880,440,null,440,660,660,null,null,null,null];
  const values=series.map((hz,i)=>read(hz,i*.022));
  assert.deepEqual(values,[null,440,440,440,440,440,440,660,660,660,660,null]);
});

test('small jitter is damped while a moving pitch stays responsive',()=>{
  const read=pitchFollower();
  const jitter=Array.from({length:30},(_,i)=>read(i%2?441:439,i*.02)).slice(8);
  assert.ok(Math.max(...jitter)-Math.min(...jitter)<.5);
  for (let i=0;i<15;i++) {
    const target=440*2**(i*30/1200);
    assert.ok(Math.abs(1200*Math.log2(read(target,.6+i*.02)/target))<20);
  }
});

test('recorded trace preserves times and gaps, rejects isolated jumps and keeps real note edges',()=>{
  const points=[440,440,880,440,440,660,660,null,220,220].map((hz,i)=>({hz,time:i*.015}));
  const trace=refineTrace(points);
  assert.deepEqual(trace.map(p=>p.hz),[440,440,440,440,440,660,660,null,220,220]);
  assert.deepEqual(trace.map(p=>p.time),points.map(p=>p.time));
  assert.equal(points[2].hz,880);
  assert.deepEqual(corrections(points,()=>440,0,trace),points);
});

test('lock ignores boundary wobble but follows clear changes even in dense systems',()=>{
  for (const edo of [22,31,120]) {
    const next=440*2**(1/edo);
    assert.equal(stableTarget(Math.sqrt(440*next)*2**(1/1200),next,440),440);
    assert.equal(stableTarget(next,next,440),next);
  }
});
