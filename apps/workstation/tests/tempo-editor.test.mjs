import test from 'node:test';import assert from 'node:assert/strict';
import {parseTempoEditor,formatTempoEditor} from '../tempo-editor.mjs';
import {beatToSeconds,beatToSecondsExact} from '../../../packages/xen-rhythm/index.mjs';
test('exact tempo rows, signed anchors, both interpolation types and roundtrip',()=>{
 const map=parseTempoEditor('-1/4','-1/2 60 linear-period\n3/2 120 linear-bpm\n7/2 60 step');
 assert.equal(map.startSeconds,'-1/4');assert.equal(beatToSecondsExact(map,'3/2'),'5/4');
 assert.ok(Math.abs(beatToSeconds(map,3.5)-(1.25+2*Math.log(2)))<1e-12);
 const fields=formatTempoEditor(map);assert.deepEqual(parseTempoEditor(fields.startSeconds,fields.points),map);
});
test('reject malformed, unordered, nonpositive or numerically unusable map',()=>{
 for(const rows of ['','0 120','0 120 linear-bpm','0 0 step','0 120 step\n0 90 step','1 120 step\n0 90 step','0 120 unknown','0 1000001 step','0 1/10000 step','0 120 step extra'])assert.throws(()=>parseTempoEditor('0',rows));
 assert.throws(()=>parseTempoEditor('no','0 120 step'));
});
