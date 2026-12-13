import test from 'node:test';
import assert from 'node:assert/strict';
import {createPitchAdapter,projectAdapterGuides} from '../pitch-adapter.mjs';
import {BigRational,makeRationalExpr,normalizeIntervalValue,createEqualDivisionTuning,createTuningPitchReference,createPitchReferenceCollection} from '../../../packages/xen-math/index.mjs';
const period=normalizeIntervalValue(makeRationalExpr(BigRational.from(2n)));
const ref=(id,n)=>createTuningPitchReference(id,createEqualDivisionTuning({id,rootHz:32,period,divisions:n}));
const c=createPitchReferenceCollection([ref('a',12),ref('b',22)]);
test('independent display selection and guide density',()=>{
 const s=createPitchAdapter(c,{visible:[{referenceId:'a',memberId:'step-0'}],targets:[{referenceId:'b',memberId:'step-0'}]});
 assert.equal(projectAdapterGuides(s,6000,6000).guides[0].members[0].referenceId,'a');
 assert.deepEqual(s.targets,[{referenceId:'b',memberId:'step-0'}]);
 const dense=createPitchAdapter(c);assert.equal(projectAdapterGuides(dense,6000,7200,1).dense,true);
 assert.equal(createPitchAdapter(c,{targets:'none'}).targets,'none');
});
test('invalid adapters and viewports are rejected',()=>{
 assert.throws(()=>createPitchAdapter({}),TypeError);
 assert.throws(()=>createPitchAdapter(c,{snapEnabled:'yes'}),TypeError);
 assert.throws(()=>projectAdapterGuides({},0,1),TypeError);
 assert.throws(()=>projectAdapterGuides(createPitchAdapter(c),2,1),RangeError);
});
