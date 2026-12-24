import test from 'node:test';
import assert from 'node:assert/strict';
import {soundRecovery} from '../src/sound-recovery.mjs';

function setup(state){
  const timers=[], calls=[];
  let context=state?{state,currentTime:1,async close(){calls.push('close');this.state='closed';}}:null;
  const audio={
    getMixInput:()=>context?{context}:null,
    prepare:async options=>{assert.ok(options.retryResume);calls.push('resume');},
    stopAll:()=>calls.push('stop')
  };
  const wake=soundRecovery(audio,()=>{},fn=>timers.push(fn));
  wake.leave();wake.enter();wake.enter();
  return {wake,context,calls,flush:()=>timers.forEach(fn=>fn()),replace:()=>{context=null;}};
}

test('no audio startup on first visit or return before first use',()=>{
  const s=setup(null);s.flush();assert.deepEqual(s.calls,[]);assert.equal(s.wake.needsTap(),false);
});
for(const state of ['suspended','interrupted']){
  test(state+' output recovers once across focus, visibility and pageshow',()=>{
    const s=setup(state);
    s.context.state='running';s.context.currentTime++;
    s.flush();assert.deepEqual(s.calls,['resume']);assert.equal(s.wake.needsTap(),false);
  });
  test(state+' output that stays blocked offers a fresh start',()=>{
    const s=setup(state);s.flush();
    assert.deepEqual(s.calls,['resume','stop','close']);assert.ok(s.wake.needsTap());
  });
}
test('stalled running output is retired, advancing output is left alone',()=>{
  const s=setup('running');s.flush();assert.deepEqual(s.calls,['stop','close']);assert.ok(s.wake.needsTap());
  const live=setup('running');live.context.currentTime++;live.flush();assert.deepEqual(live.calls,[]);
});
test('a second departure or context replacement cancels the previous check',()=>{
  const s=setup('running');s.wake.leave();s.flush();assert.deepEqual(s.calls,[]);
  const t=setup('running');t.replace();t.flush();assert.deepEqual(t.calls,[]);
});
test('closed output waits for a tap',()=>{
  const s=setup('closed');s.flush();assert.deepEqual(s.calls,[]);assert.ok(s.wake.needsTap());
});
