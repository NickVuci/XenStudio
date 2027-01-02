import test from 'node:test';
import assert from 'node:assert/strict';
import {observe,plan,owned,decide} from './nightly-report.mjs';

const bot = {login:'github-actions[bot]'};
const key = 'ui/verifyPhone';
function scan(id, bad=[], good=[]) {
  const jobs = [...bad,...good].map(b=>({
    name:'browsers ('+b+')', conclusion:bad.includes(b)?'failure':'success',
    log:'2027-01-02T03:22:35Z '+(bad.includes(b)?'FAILED':'OK')+' '+b+' verifyPhone'
  }));
  return {id,sha:'abc',date:'2027-01-02',results:observe(jobs)};
}
test('one issue across browsers, explicit recovery, reopen, no duplicate reruns',()=>{
  const apply=(s,i)=>plan('owner/repo',1,key,i,[s]);
  let i={...apply(scan(1,['webkit','chromium'])),user:bot};
  assert.equal(i.state,'open');
  assert.deepEqual(owned(i).affected,['webkit','chromium']);
  assert.equal(apply(scan(1,['webkit']),i),undefined);
  assert.equal(apply(scan(2,['webkit']),{...i,user:{login:'human'}}),undefined);
  assert.equal(apply(scan(2,['webkit']),{...i,pull_request:{}}),undefined);
  for(let id=2;id<=5;id++) {
    i={...apply(scan(id,[],id===2?['webkit']:['webkit','chromium']),i),user:bot};
    assert.equal(i.state,id===5?'closed':'open');
  }
  assert.equal(apply(scan(6,['chromium']),i).state,'open');
});
test('thresholds and manual review',()=>{
  const f={fail:['node'],pass:[]}, p={fail:[],pass:['node']};
  assert.equal(decide('integrity',[f,p,p,p,p,p],true),'open');
  assert.equal(decide('performance',[f,p,p,p,p,f],false),undefined);
  assert.equal(decide('performance',[f,p,p,p,f],false),'open');
  assert.equal(decide('performance',[f,p,p,p,p,p],true),'closed');
  assert.equal(decide('infrastructure',[f,p,f,f],false),undefined);
  assert.equal(decide('infrastructure',[f,f,f],false),'open');
  assert.equal(decide('infrastructure',[f,p,p],true),'closed');
});
test('independent benchmark metrics and ignored cancellations',()=>{
  const results=observe([{name:'perf (firefox)',conclusion:'failure',
    log:'BENCH_CHECKS ["presets","effects stage reverb2s"]\n- effects stage reverb2s costs 1.27× its baseline'},
    {name:'perf (chromium)',conclusion:'cancelled',log:'- presets cost 1.2×'}]);
  assert.deepEqual(results.get('performance/presets').pass,['firefox']);
  assert.deepEqual(results.get('performance/effects stage reverb2s').fail,['firefox']);
});
test('TAP and render suites',()=>{
  const results=observe([{name:'long',conclusion:'failure',
    log:'ok 1 - edits\nok 2 - omitted # SKIP\n=== render-export.mjs [chromium]\nFAILED: render-export.mjs'}]);
  assert.deepEqual(results.get('integrity/edits').pass,['chromium']);
  assert.ok(!results.has('integrity/omitted'));
  assert.deepEqual(results.get('audio/render-export.mjs').fail,['chromium']);
});
